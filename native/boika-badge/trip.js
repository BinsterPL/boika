// SPDX-License-Identifier: MIT
// The trip computer's average consumption, as the cluster shows it.
//
// de.bmw.infotainment.KombiIF.statusBordcomputerAverage through field.js (one
// proxy for the interface): consumptionAverage1BC1 / consumptionAverage2BC2 in
// 0.1 of the car's unit, 65535 = none. Field names, scaling and units follow
// apps/live_data in cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026
// cauliflowermossgrape).
//
// watch(onAvg, log) calls onAvg({ trip1, trip2, unit }) on every notification and
// every read (every 10 s), and returns { stop(), setPoll(ms) }.
'use strict';

const field = require('./field.js');

const IFACE = 'de.bmw.infotainment.KombiIF';
const FIELD = 'statusBordcomputerAverage';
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
    return field.watch(IFACE, FIELD, function (s) {
        if (typeof s !== 'object') return;
        onAvg({
            trip1: value(s.consumptionAverage1BC1),
            trip2: value(s.consumptionAverage2BC2),
            unit: UNITS[s.statusUnitOfMeasurementConsumptionBC] || 'l/100 km'
        });
    }, function (m) { log('spalanie: ' + m); }, POLL_MS);
}

module.exports = { watch: watch, value: value };
