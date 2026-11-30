// SPDX-License-Identifier: MIT
// Learns the factor between the engine unit's fuel rate (fuel.js, its scaling
// from the catalogue) and the car's own fuel figure, from the trip computer:
// its average (KombiIF.statusBordcomputerAverage, trip 1) times its distance
// (statusBordcomputerTravelData.wayPassed) is the fuel it counted. Over every
// stretch of at least STEP_KM of one trip computer trip, the fuel it counted is
// compared with the rate read added up over the same time; the factor follows
// that ratio (the first one whole, then a part of each).
//
// create(store, log) -> { raw(litres), travel(km), average(l/100 km), k() }
'use strict';

const STEP_KM = 15;
const MIN_L = 0.4;             // less fuel than this in a stretch says too little
const K_MIN = 0.4;
const K_MAX = 3;
const WEIGHT = 0.3;            // of a new stretch, once a factor is known

function create(store, log) {
    let rawL = 0;              // the engine unit's litres added up, unscaled
    let way = null;
    let avg = null;
    let anchor = null;         // { way, carL, rawL }

    function check() {
        if (way === null || avg === null) return;
        const carL = avg * way / 100;
        if (!anchor || way < anchor.way) { anchor = { way: way, carL: carL, rawL: rawL }; return; }   // a new trip
        if (way - anchor.way < STEP_KM) return;
        const dCar = carL - anchor.carL;
        const dRaw = rawL - anchor.rawL;
        anchor = { way: way, carL: carL, rawL: rawL };
        if (dRaw < MIN_L || dCar <= 0) return;
        const kNew = dCar / dRaw;
        if (kNew < K_MIN || kNew > K_MAX) {
            log('kalibracja spalania: pomijam odcinek (x' + kNew.toFixed(2) + ')');
            return;
        }
        const n = store.fuelKLearned();
        const k = n ? store.fuelK() * (1 - WEIGHT) + kNew * WEIGHT : kNew;
        store.setFuelK(k, n + 1);
        log('kalibracja spalania: odcinek ' + (Math.round(dCar * 100) / 100) + ' l wg auta / ' +
            (Math.round(dRaw * 100) / 100) + ' l odczytu = x' + kNew.toFixed(2) + ', przelicznik x' + k.toFixed(3));
    }

    return {
        /* litres of fuel the engine unit's rate gave since the last call, unscaled */
        raw: function (l) { if (l > 0) rawL += l; },
        travel: function (km) { way = typeof km === 'number' && km >= 0 && km < 65535 ? km : null; check(); },
        average: function (v) { avg = typeof v === 'number' && v > 0 ? v : null; check(); },
        k: function () { return store.fuelK(); }
    };
}

module.exports = { create: create };
