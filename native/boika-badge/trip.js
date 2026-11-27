// SPDX-License-Identifier: MIT
// The trip computer's average consumption, as the cluster shows it.
//
// de.bmw.infotainment.KombiIF.statusBordcomputerAverage through someipq.js:
// consumptionAverage1BC1 / consumptionAverage2BC2 in 0.1 of the car's unit,
// 65535 = none. Field names, scaling and units follow apps/live_data in
// cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// watch(onAvg, log) calls onAvg({ trip1, trip2, unit }) on every notification and
// every read (every 10 s), and returns { stop(), setPoll(ms) }.
'use strict';

const someipq = require('./someipq.js');

const IFACE = 'de.bmw.infotainment.KombiIF';
const FIELD = 'statusBordcomputerAverage';
const ENTRY = { instances: '1', attributes: { [FIELD]: 'rs' } };
const NONE = 65535;
const UNITS = {
    VERBRAUCH_IN_L_S_100KM: 'l/100 km', VERBRAUCH_IN_KM_S_L: 'km/l', VERBRAUCH_IN_MPG_UK: 'mpg', VERBRAUCH_IN_MPG_US: 'mpg',
    1: 'l/100 km', 2: 'mpg', 3: 'mpg', 4: 'km/l'
};
const POLL_MS = 10000;

function value(raw) {
    return typeof raw === 'number' && raw !== NONE ? raw / 10 : null;
}

function watch(onAvg, log) {
    let proxy = null;
    let stopped = false;
    let pollMs = POLL_MS;
    let pollTimer = null;
    const handle = function (v) {
        const s = v && typeof v === 'object' && v[FIELD] && typeof v[FIELD] === 'object' ? v[FIELD] : v;
        if (!s || typeof s !== 'object' || stopped) return;
        try {
            onAvg({
                trip1: value(s.consumptionAverage1BC1),
                trip2: value(s.consumptionAverage2BC2),
                unit: UNITS[s.statusUnitOfMeasurementConsumptionBC] || 'l/100 km'
            });
        } catch (e) {
            log('spalanie: ' + e.message);
        }
    };
    let cfg;
    try {
        cfg = someipq.config(IFACE, ENTRY);
        someipq.native();
    } catch (e) {
        log('spalanie niedostepne: ' + e.message);
        return { stop: function () {}, setPoll: function () {} };
    }
    const poll = function () {
        pollTimer = null;
        if (stopped || !proxy || !proxy.getValue) return;
        someipq.tick(function () { return proxy.getValue(FIELD, 3000); })
            .then(handle, function () { /* no answer this time */ })
            .then(function () { if (!stopped) pollTimer = setTimeout(poll, pollMs); });
    };
    someipq.tick(function () {
        return someipq.native().buildProxy(cfg, '1').then(function (p) { return p.init().then(function () { return p; }); });
    }).then(function (p) {
        proxy = p;
        log('spalanie: subskrybuje ' + IFACE + '.' + FIELD);
        return someipq.tick(function () { return p.subscribe({ name: FIELD, onReceive: handle }); })
            .catch(function (e) { log('spalanie: subskrypcja: ' + (e && e.message ? e.message : e)); });
    }).then(function () { if (proxy) poll(); })
        .catch(function (e) { log('spalanie: ' + (e && e.message ? e.message : e)); });
    return {
        stop: function () {
            stopped = true;
            clearTimeout(pollTimer);
            if (proxy && proxy.shutdown) {
                try { proxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        },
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

module.exports = { watch: watch, value: value };
