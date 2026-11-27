// SPDX-License-Identifier: MIT
// Diesel particulate filter (DPF) of a B47 / B57 engine, for the bar under the badge.
//
// Read from the engine unit (DDE, address 0x12) over the head unit's own
// diagnostic link (TASU) with ReadDataByIdentifier only: readonly-diag.js
// refuses every other request before it leaves the head unit, so nothing in
// the car is changed. Which units are B47 / B57 DDEs (their SGBD index from
// 22 F1 50), the identifiers and their scaling, and "hotter than 500 C before
// the filter = a regeneration is likely running" come from apps/service in
// cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// The DDE says nothing directly about a running regeneration, so:
//   start  the temperature before the filter stays at or above REGEN_ON for
//          REGEN_HOLD_MS (a hard pull is shorter than that)
//   end    it stays below REGEN_OFF for two reads, or the regeneration counter
//          goes up: 'done' when the counter went up (or the distance since the
//          last one went back to ~0), 'interrupted' when soot was burnt but the
//          counter did not move, nothing when no soot was burnt (just hot driving).
//
// watch(onState, onEvent, log) -> { stop(), wake() }
//   onState(s)  s = { status, index, temp, soot, regens, sinceKm, avgKm, regen, frac }
//               status: 'starting' | 'no-link' | 'no-answer' | 'not-diesel' | 'ok'
//   onEvent(e)  'start' | 'done' | 'interrupted'
'use strict';

const someipq = require('./someipq.js');
const { ReadOnlyDiag } = require('./readonly-diag.js');
const { DidReader } = require('./dids.js');

const TASU = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const ENTRIES = {
    [TASU]: { instances: 'SystemFunctionsInternalTasuInst1', methods: ['sendTasuRequest'], broadcasts: ['sendTasuResponse'] }
};
const DDE = 0x12;
// B47 / B57 DDE SGBD indexes (D70BX7A0 / D75BX7A0 / D83BX7C0), from apps/service.
const DDE_INDEXES = ['0F1F70', '0F1F80', '0F1F90', '0F1FA0', '0F1FE8', '0F1FF0', '0F1FF4', '0F1FF8', '0F2670', '0F2674', '0F2678', '0F267C'];
const DIDS = {
    temp: [{ did: '4502', bytes: 2, factor: 0.03128099, offset: -50, min: -40, max: 1000 }],  // before the filter, C
    soot: [{ did: '44BE', bytes: 2, factor: 0.01525902, min: 0, max: 200 }],                  // soot in it, g
    regens: [{ did: '44B8', bytes: 2, min: 0, max: 65000 }],                                  // successful regenerations
    sinceKm: [{ did: '44BF', bytes: 4, factor: 0.001, min: 0, max: 100000 }],                 // distance since the last
    avgKm: [{ did: '44C7', bytes: 2, min: 0, max: 65000 }]                                    // average distance between
};
const REGEN_ON = 500;
const REGEN_OFF = 450;
const REGEN_HOLD_MS = 60000;
const BURNT_G = 2;            // soot burnt that tells a cut-short regeneration from hot driving
const POLL_MS = 20000;
const POLL_HOT_MS = 8000;     // while hot or regenerating
const IDENTIFY_RETRY_MS = 30000;
const WAKE_MS = 60000;

function watch(onState, onEvent, log, opts) {
    const o = opts || {};
    const pollMs = o.pollMs || POLL_MS;
    const hotMs = o.hotMs || POLL_HOT_MS;
    const holdMs = o.holdMs != null ? o.holdMs : REGEN_HOLD_MS;
    const dlog = {
        info: function (m) { log('DPF: ' + m); },
        warn: function (m) { log('DPF: ' + m); },
        error: function (m) { log('DPF: ' + m); }
    };
    const s = { status: 'starting', index: null, temp: null, soot: null, regens: null, sinceKm: null, avgKm: null, regen: false, frac: null };
    let link = null;
    let reader = null;
    let stopped = false;
    let timer = null;
    let round = 0;
    let hotSince = null;
    let coolReads = 0;
    let atStart = null;            // { soot, regens, sinceKm } when the regeneration began
    let lastWake = 0;

    const emit = function () { try { onState(Object.assign({}, s)); } catch (e) { log('DPF: ' + e.message); } };
    const event = function (e) { try { onEvent(e); } catch (x) { log('DPF: ' + x.message); } };
    const later = function (ms, fn) { if (!stopped) { clearTimeout(timer); timer = setTimeout(fn, ms); } };

    function identify() {
        if (stopped) return;
        link.wake(DDE);
        link.read(DDE, 0xF150, 4000).then(function (u) {
            if (stopped) return;
            if (!u || u[0] !== 0x62 || u.length < 6) {
                if (s.status !== 'no-answer') { s.status = 'no-answer'; emit(); }
                later(IDENTIFY_RETRY_MS, identify);
                return;
            }
            s.index = [u[3], u[4], u[5]].map(function (b) { return (b < 16 ? '0' : '') + b.toString(16).toUpperCase(); }).join('');
            if (DDE_INDEXES.indexOf(s.index) < 0) {
                s.status = 'not-diesel';
                log('DPF: sterownik silnika ' + s.index + ' nie jest znanym DDE B47/B57, wskaznik DPF wylaczony');
                emit();
                return;
            }
            s.status = 'ok';
            log('DPF: sterownik silnika DDE ' + s.index + ', czytam filtr co ' + pollMs / 1000 + ' s');
            emit();
            poll();
        }, function (e) {
            log('DPF: ' + (e && e.message ? e.message : e));
            later(IDENTIFY_RETRY_MS, identify);
        });
    }

    function finish(reason) {
        const burnt = atStart && atStart.soot != null && s.soot != null ? atStart.soot - s.soot : null;
        const counted = atStart && atStart.regens != null && s.regens != null && s.regens > atStart.regens;
        const reset = atStart && atStart.sinceKm != null && s.sinceKm != null && atStart.sinceKm > 20 && s.sinceKm < 5;
        s.regen = false;
        s.frac = null;
        hotSince = null;
        coolReads = 0;
        if (counted || reset) {
            log('DPF: wypalanie zakonczone (' + reason + (burnt != null ? ', spalono ' + burnt.toFixed(1) + ' g' : '') + ')');
            event('done');
        } else if (burnt != null && burnt >= BURNT_G) {
            log('DPF: wypalanie przerwane (spalono ' + burnt.toFixed(1) + ' g)');
            event('interrupted');
        } else {
            log('DPF: goraco bez wypalania (szybka jazda), pomijam');
            event('cancel');
        }
        atStart = null;
    }

    function step() {
        const now = Date.now();
        if (s.regen) {
            if (atStart.regens != null && s.regens != null && s.regens > atStart.regens) { finish('licznik'); return; }
            if (s.temp != null && s.temp < REGEN_OFF) {
                if (++coolReads >= 2) { finish('temperatura'); return; }
            } else {
                coolReads = 0;
            }
            if (atStart.soot != null && s.soot != null) {
                const end = Math.min(3, atStart.soot * 0.2);
                s.frac = atStart.soot - end > 0.5 ? Math.max(0, Math.min(1, (atStart.soot - s.soot) / (atStart.soot - end))) : null;
            }
            return;
        }
        if (s.temp != null && s.temp >= REGEN_ON) {
            if (hotSince === null) hotSince = now;
            if (now - hotSince >= holdMs) {
                s.regen = true;
                s.frac = 0;
                coolReads = 0;
                atStart = { soot: s.soot, regens: s.regens, sinceKm: s.sinceKm };
                log('DPF: wypalanie (' + Math.round(s.temp) + ' C przed filtrem, sadza ' +
                    (s.soot != null ? s.soot.toFixed(1) + ' g' : '?') + ')');
                event('start');
            }
        } else {
            hotSince = null;
        }
    }

    function poll() {
        if (stopped) return;
        if (link.silent(DDE) && Date.now() - lastWake >= WAKE_MS) {     // asleep: ask again now and then
            lastWake = Date.now();
            link.wake(DDE);
        }
        const names = ['temp', 'soot', 'regens'];
        if (round++ % 3 === 0 || s.regen) names.push('sinceKm');
        if (round % 15 === 1) names.push('avgKm');
        names.reduce(function (p, n) {
            return p.then(function () {
                return reader.value(n, DIDS[n]).then(function (v) {
                    if (v !== null) s[n] = n === 'regens' || n === 'avgKm' ? Math.round(v) : v;
                    else if (n === 'temp') s.temp = null;
                });
            });
        }, Promise.resolve()).then(function () {
            if (stopped) return;
            step();
            emit();
            const hot = s.regen || (s.temp != null && s.temp >= REGEN_OFF);
            later(hot ? hotMs : pollMs, poll);
        }, function (e) {
            log('DPF: ' + (e && e.message ? e.message : e));
            later(pollMs, poll);
        });
    }

    try {
        link = new ReadOnlyDiag(someipq.signalsFor(ENTRIES), dlog);
    } catch (e) {
        s.status = 'no-link';
        log('DPF: niedostepny: ' + e.message);
        emit();
        return { stop: function () {}, wake: function () {} };
    }
    reader = new DidReader(link, { ecu: DDE });
    emit();
    link.init().then(function () {
        if (stopped) return;
        if (!link.ready) {
            s.status = 'no-link';
            log('DPF: niedostepny: ' + (link.error || 'brak lacza diagnostycznego'));
            emit();
            return;
        }
        identify();
    });
    return {
        stop: function () { stopped = true; clearTimeout(timer); link.cancel(); },
        /* The engine is running again: ask the DDE now instead of after a pause. */
        wake: function () { if (link) link.wake(DDE); }
    };
}

module.exports = { watch: watch, DDE_INDEXES: DDE_INDEXES, REGEN_ON: REGEN_ON };
