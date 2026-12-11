// SPDX-License-Identifier: MIT
// 12 V battery voltage, read-only over the shared diagnostic link (ddelink.js).
//
// Candidates, the first that answers wins (DidReader keeps asking that one):
// UDS 22 F442 / OBD 01 42 "control module voltage" from the engine unit (0x12),
// its battery sensor value 5853, then the gearbox (0x18) and the body controller
// (0x40); 0.001 V, plausible 5-18 V. The list follows apps/redline/electrical.js
// in cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// watch(onVolts, log) -> { stop(), wake() }: reads once after each start (wake) and every 30 min, and calls
// onVolts(volts | null).
'use strict';

const ddelink = require('./ddelink.js');
const { DidReader } = require('./dids.js');

const VOLT = { bytes: 2, factor: 0.001, min: 5, max: 18, timeoutMs: 1500 };
const CANDIDATES = [
    Object.assign({ ecu: 0x12, did: 'F442' }, VOLT),
    Object.assign({ ecu: 0x12, obd: '42' }, VOLT),
    Object.assign({ ecu: 0x12, did: '5853' }, VOLT),
    Object.assign({ ecu: 0x18, did: 'F442' }, VOLT),
    Object.assign({ ecu: 0x40, did: 'F442' }, VOLT)
];
const POLL_MS = 30 * 60000;   // once after each start (wake()), then now and then
const ECUS = [0x12, 0x18, 0x40];

function watch(onVolts, log, opts) {
    const every = (opts && opts.pollMs) || POLL_MS;
    let stopped = false;
    let timer = null;
    let reader = null;
    let link = null;
    const poll = function () {
        timer = null;
        if (stopped || !reader) return;
        reader.value('volts', CANDIDATES).then(function (v) {
            try { onVolts(typeof v === 'number' ? v : null); } catch (e) { log('akumulator: ' + e.message); }
        }, function () {}).then(function () { if (!stopped) timer = setTimeout(poll, every); });
    };
    ddelink.get(log).ready.then(function (l) {
        link = l;
        reader = new DidReader(link, { ecu: 0x12 });
        poll();
    }, function (e) { log('napiecie akumulatora niedostepne: ' + (e && e.message ? e.message : e)); });
    return {
        stop: function () { stopped = true; clearTimeout(timer); },
        /* The car is awake again: ask now. */
        wake: function () {
            if (!link) return;
            ECUS.forEach(function (e) { link.wake(e); });
            clearTimeout(timer);
            timer = setTimeout(poll, 500);
        }
    };
}

module.exports = { watch: watch };
