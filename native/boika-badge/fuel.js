// SPDX-License-Identifier: MIT
// Live fuel consumption for the consumption panel.
//
// Fuel rate from the engine unit (0x12) over the shared read-only link
// (ddelink.js), the first source that answers: UDS 22 5656 (u16 x 0.00119209
// ml/s), OBD 01 5E (u16 x 0.05 l/h), UDS 22 4521 (fuel mass, u16 x 0.1 kg/h over
// diesel's 0.835 kg/l). Speed from de.bmw.infotainment.vehicle.Vehicle2
// statusCarSpeed2 (x 0.015625 km/h, 65535 = none). Sources, scalings and the
// smoothing follow apps/redline/fuel.js and apps/live_data in
// cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// watch(onLive, log) -> { stop(), rate(ms) }: reads both every ms (0 = not at all)
// and calls onLive({ now, standing, lph, kmh, t }): now (smoothed) in l/100 km, or
// in l/h when standing (under 5 km/h), null when the engine unit gives no rate;
// lph and kmh as read this time (null = none), for adding up trips.
'use strict';

const someipq = require('./someipq.js');
const ddelink = require('./ddelink.js');
const { DidReader } = require('./dids.js');

const SPEED_IFACE = 'de.bmw.infotainment.vehicle.Vehicle2';
const SPEED_FIELD = 'statusCarSpeed2';
const SPEED_ENTRY = { instances: '1', attributes: { [SPEED_FIELD]: 'rs' } };
const RATE = [
    { ecu: 0x12, did: '5656', bytes: 2, factor: 0.00119209 * 3.6, min: 0, max: 150 },
    { ecu: 0x12, obd: '5E', bytes: 2, factor: 0.05, min: 0, max: 150 },
    { ecu: 0x12, did: '4521', bytes: 2, factor: 0.1 / 0.835, min: 0, max: 150 }
];
const BACKOFF_MS = 15000;      // after MISSES reads without a rate (engine off, unit asleep)
const MISSES = 5;
const TAU_MS = 600;            // smoothing time constant
const RESET_MS = 5000;         // a longer gap starts the smoothing again
const SLOW_KMH = 5;

function watch(onLive, log) {
    let stopped = false;
    let every = 0;
    let lastRate = null;
    let timer = null;
    let busy = false;
    let speedProxy = null;
    let speed = null;
    let reader = null;
    let link = null;
    let misses = 0;
    let lph = null;            // smoothed
    let lphAt = 0;
    let reads = 0;

    let speedCfg = null;
    try {
        speedCfg = someipq.config(SPEED_IFACE, SPEED_ENTRY);
        someipq.native();
    } catch (e) {
        log('predkosc niedostepna: ' + e.message);
    }
    const readSpeed = function (v) {
        const s = v && typeof v === 'object' && v[SPEED_FIELD] && typeof v[SPEED_FIELD] === 'object' ? v[SPEED_FIELD] : v;
        const raw = s && s.speedVehicleCentreOfGravity;
        speed = typeof raw === 'number' && raw !== 65535 ? raw * 0.015625 : null;
    };
    if (speedCfg) {
        someipq.tick(function () {
            return someipq.native().buildProxy(speedCfg, '1').then(function (p) { return p.init().then(function () { return p; }); });
        }).then(function (p) {
            speedProxy = p;
            return someipq.tick(function () { return p.subscribe({ name: SPEED_FIELD, onReceive: readSpeed }); }).catch(function () {});
        }).catch(function (e) { log('predkosc: ' + (e && e.message ? e.message : e)); });
    }
    ddelink.get(log).ready.then(function (l) {
        link = l;
        reader = new DidReader(link, { ecu: 0x12 });
    }, function (e) { log('spalanie na zywo niedostepne: ' + (e && e.message ? e.message : e)); });

    function report() {
        let now = null;
        const standing = speed === null || speed < SLOW_KMH;
        if (lph !== null && Date.now() - lphAt < Math.max(3000, every + 1000)) now = standing ? lph : lph / speed * 100;
        try {
            onLive({ now: now, standing: standing, lph: lastRate, kmh: speed, t: Date.now() });
        } catch (e) { log('spalanie: ' + e.message); }
    }

    function tickOnce() {
        timer = null;
        if (stopped || !every || busy) return;
        busy = true;
        // the speed every other read (it changes slower than the fuel rate, and the car may notify it)
        const wantSpeed = speed === null || (reads++ % 2) === 0;
        const speedRead = wantSpeed && speedProxy && speedProxy.getValue
            ? someipq.tick(function () { return speedProxy.getValue(SPEED_FIELD, 1500); }).then(readSpeed, function () {})
            : Promise.resolve();
        speedRead.then(function () {
            if (!reader) return null;
            if (misses >= MISSES && link.silent(0x12)) link.wake(0x12);
            return reader.value('rate', RATE);
        }).then(function (v) {
            const t = Date.now();
            lastRate = typeof v === 'number' ? v : null;
            if (typeof v === 'number') {
                misses = 0;
                if (lph === null || t - lphAt > RESET_MS) lph = v;
                else lph += (v - lph) * (1 - Math.exp(-(t - lphAt) / TAU_MS));
                lphAt = t;
            } else if (reader) {
                misses++;
            }
            report();
        }, function () { misses++; }).then(function () {
            busy = false;
            if (!stopped && every) timer = setTimeout(tickOnce, misses >= MISSES ? BACKOFF_MS : every);
        });
    }

    return {
        stop: function () {
            stopped = true;
            clearTimeout(timer);
            if (speedProxy && speedProxy.shutdown) {
                try { speedProxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        },
        /* How often to read: fast while the panel shows, slower for the trip only, 0 = not. */
        rate: function (ms) {
            if (ms === every) return;
            const was = every;
            every = ms;
            if (!every) { clearTimeout(timer); timer = null; return; }
            if (!was || (timer && ms < was)) {
                clearTimeout(timer);
                timer = null;
                if (!busy) { if (!was) misses = 0; tickOnce(); }
            }
        },
        /* The car is awake again: ask the engine unit now. */
        wake: function () {
            misses = 0;
            if (link) link.wake(0x12);
            if (every && timer) { clearTimeout(timer); timer = null; tickOnce(); }
        }
    };
}

module.exports = { watch: watch };
