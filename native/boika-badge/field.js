// SPDX-License-Identifier: MIT
// Watches one SOME/IP field through someipq.js on a proxy of its own (so a
// field this car's catalog lacks cannot take others down with it): subscribes,
// and reads it every pollMs as well, since not every car notifies every field.
//
// watch(iface, field, onValue, log, pollMs) -> { stop(), setPoll(ms) }
'use strict';

const someipq = require('./someipq.js');

function watch(iface, field, onValue, log, pollMs) {
    let proxy = null;
    let stopped = false;
    let timer = null;
    let every = pollMs || 5000;
    const name = iface.split('.').pop() + '.' + field;
    const handle = function (v) {
        const s = v && typeof v === 'object' && v[field] && typeof v[field] === 'object' ? v[field] : v;
        if (s === undefined || s === null || stopped) return;
        try { onValue(s); } catch (e) { log(name + ': ' + e.message); }
    };
    let cfg;
    try {
        cfg = someipq.config(iface, { instances: '1', attributes: { [field]: 'rs' } });
        someipq.native();
    } catch (e) {
        log(name + ' niedostepne: ' + e.message);
        return { stop: function () {}, setPoll: function () {} };
    }
    const poll = function () {
        timer = null;
        if (stopped || !proxy || !proxy.getValue) return;
        someipq.tick(function () { return proxy.getValue(field, 3000); })
            .then(handle, function () { /* no answer this time */ })
            .then(function () { if (!stopped) timer = setTimeout(poll, every); });
    };
    someipq.tick(function () {
        return someipq.native().buildProxy(cfg, '1').then(function (p) { return p.init().then(function () { return p; }); });
    }).then(function (p) {
        proxy = p;
        return someipq.tick(function () { return p.subscribe({ name: field, onReceive: handle }); }).catch(function () {});
    }).then(function () { if (proxy) poll(); })
        .catch(function (e) { log(name + ': ' + (e && e.message ? e.message : e)); });
    return {
        stop: function () {
            stopped = true;
            clearTimeout(timer);
            if (proxy && proxy.shutdown) {
                try { proxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        },
        setPoll: function (ms) {
            if (ms === every) return;
            every = ms;
            if (timer) { clearTimeout(timer); timer = setTimeout(poll, Math.min(ms, 1000)); }
        }
    };
}

module.exports = { watch: watch };
