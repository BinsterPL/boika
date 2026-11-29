// SPDX-License-Identifier: MIT
// Engine temperatures from the car, for the warm-up bar.
//
// de.bmw.infotainment.vehicle.CDS statusEngineTemperature through field.js (one
// proxy for the interface, BMW's generator on the unit). Field names and
// scaling follow car_vitals in cauliflowermossgrape/idrive7-apps (MIT,
// Copyright (c) 2026 cauliflowermossgrape).
//
// watch(onTemps, log) calls onTemps({ oil, coolant }) in degrees C (null when
// the car sends none) on every notification and every read, and returns
// { stop(), setPoll(ms) }. The field is read every 3 s by default as well,
// since not every car notifies it.
'use strict';

const field = require('./field.js');

const IFACE = 'de.bmw.infotainment.vehicle.CDS';
const FIELD = 'statusEngineTemperature';
const INVALID = 255;
const OFFSET = -48;          // BMW's scaling: raw - 48 = degrees C
const POLL_FAST_MS = 3000;

function degrees(raw) {
    return typeof raw === 'number' && raw !== INVALID ? raw + OFFSET : null;
}

function watch(onTemps, log) {
    return field.watch(IFACE, FIELD, function (s) {
        if (typeof s !== 'object') return;
        onTemps({ oil: degrees(s.temperatureEngineOilDrive), coolant: degrees(s.temperatureEngineDrive) });
    }, function (m) { log('temperatura silnika: ' + m); }, POLL_FAST_MS);
}

module.exports = { watch: watch, degrees: degrees, POLL_FAST_MS: POLL_FAST_MS };
