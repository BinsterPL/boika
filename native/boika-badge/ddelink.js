// SPDX-License-Identifier: MIT
// One read-only diagnostic link (TASU, readonly-diag.js) for everything that asks
// the engine unit: the DPF indicator and the live fuel consumption. Its queue
// keeps their requests one at a time.
'use strict';

const someipq = require('./someipq.js');
const { ReadOnlyDiag } = require('./readonly-diag.js');

const TASU = 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu';
const ENTRIES = {
    [TASU]: { instances: 'SystemFunctionsInternalTasuInst1', methods: ['sendTasuRequest'], broadcasts: ['sendTasuResponse'] }
};

let shared = null;

/* { link, ready } - ready resolves with the link, or rejects when there is none. */
function get(log) {
    if (shared) return shared;
    const dlog = {
        info: function (m) { log('diagnostyka: ' + m); },
        warn: function (m) { log('diagnostyka: ' + m); },
        error: function (m) { log('diagnostyka: ' + m); }
    };
    let link;
    try {
        link = new ReadOnlyDiag(someipq.signalsFor(ENTRIES), dlog);
    } catch (e) {
        shared = { link: null, ready: Promise.reject(e) };
        shared.ready.catch(function () {});
        return shared;
    }
    const ready = link.init().then(function () {
        if (!link.ready) throw new Error(link.error || 'brak lacza diagnostycznego');
        return link;
    });
    ready.catch(function () {});
    shared = { link: link, ready: ready };
    return shared;
}

module.exports = { get: get };
