// SPDX-License-Identifier: MIT
// Engine temperatures from the car, for the warm-up bar.
//
// de.bmw.infotainment.vehicle.CDS through someipq.js (BMW's generator on the
// unit, one native call at a time). Field names and scaling follow car_vitals in
// cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// watch(onTemps, log) calls onTemps({ oil, coolant }) in degrees C (null when
// the car sends none) on every notification and every read, and returns
// { stop(), setPoll(ms) }. The field is read every 3 s by default as well,
// since not every car notifies it.
'use strict';

const someipq = require('./someipq.js');

const IFACE = 'de.bmw.infotainment.vehicle.CDS';
const FIELD = 'statusEngineTemperature';
const INVALID = 255;
const OFFSET = -48;          // BMW's scaling: raw - 48 = degrees C
const POLL_FAST_MS = 3000;
const ENTRY = { instances: '1', attributes: { [FIELD]: 'rs' } };
const tick = someipq.tick;

function degrees(raw) {
    return typeof raw === 'number' && raw !== INVALID ? raw + OFFSET : null;
}

function watch(onTemps, log) {
    let proxy = null;
    let stopped = false;
    let pollMs = POLL_FAST_MS;
    let pollTimer = null;
    let notified = false;
    const handle = function (v) {
        const s = v && typeof v === 'object' && v[FIELD] && typeof v[FIELD] === 'object' ? v[FIELD] : v;
        if (!s || typeof s !== 'object' || stopped) return;
        try {
            onTemps({ oil: degrees(s.temperatureEngineOilDrive), coolant: degrees(s.temperatureEngineDrive) });
        } catch (e) {
            log('temperatura silnika: ' + e.message);
        }
    };
    const onNotify = function (v) {
        if (!notified) {
            notified = true;
            log('temperatura silnika: auto samo wysyla zmiany');
        }
        handle(v);
    };
    let cfg;
    try {
        cfg = someipq.config(IFACE, ENTRY);
        someipq.native();
    } catch (e) {
        log('temperatura silnika niedostepna: ' + e.message);
        return { stop: function () {}, setPoll: function () {} };
    }
    // Some cars never notify this field (the value only comes on a read), so
    // it is also read every pollMs, one read at a time.
    const poll = function () {
        pollTimer = null;
        if (stopped || !proxy || !proxy.getValue) return;
        tick(function () { return proxy.getValue(FIELD, 3000); })
            .then(handle, function () { /* no answer this time */ })
            .then(function () {
                if (!stopped) pollTimer = setTimeout(poll, pollMs);
            });
    };
    tick(function () { return someipq.native().buildProxy(cfg, '1').then(function (p) { return p.init().then(function () { return p; }); }); })
        .then(function (p) {
            proxy = p;
            log('temperatura silnika: subskrybuje ' + IFACE + '.' + FIELD + ', odczyt co ' + pollMs / 1000 + ' s');
            return tick(function () { return p.subscribe({ name: FIELD, onReceive: onNotify }); })
                .catch(function (e) { log('temperatura silnika: subskrypcja: ' + (e && e.message ? e.message : e)); });
        })
        .then(function () { if (proxy) poll(); })
        .catch(function (e) { log('temperatura silnika: ' + (e && e.message ? e.message : e)); });
    return {
        stop: function () {
            stopped = true;
            clearTimeout(pollTimer);
            if (proxy && proxy.shutdown) {
                try { proxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        },
        /* How often to read: fast while warming or while the app is open. */
        setPoll: function (ms) {
            if (ms === pollMs) return;
            pollMs = ms;
            if (pollTimer) {
                clearTimeout(pollTimer);
                pollTimer = setTimeout(poll, Math.min(ms, 1000));
            }
        }
    };
}

module.exports = { watch: watch, degrees: degrees, POLL_FAST_MS: POLL_FAST_MS };
