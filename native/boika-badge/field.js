// SPDX-License-Identifier: MIT
// Watches SOME/IP fields through someipq.js, one proxy per interface: every
// field asked for on an interface while the service starts goes into that one
// proxy (two proxies of one interface in one process can take each other's
// replies). Each field is subscribed and also read every pollMs, since not
// every car notifies every field. Should the car's catalog lack one of the
// fields (BMW's generator then refuses the whole interface), each field gets a
// proxy of its own instead, so the others still work.
//
// watch(iface, field, onValue, log, pollMs) -> { stop(), setPoll(ms) }
'use strict';

const someipq = require('./someipq.js');

const hubs = new Map();        // key -> { iface, fields: [names], watchers: [], proxy, started }

function hubFor(key, iface) {
    let h = hubs.get(key);
    if (!h) {
        h = { key: key, iface: iface, fields: [], watchers: [], proxy: null, scheduled: false, built: false };
        hubs.set(key, h);
    }
    return h;
}

function valueOf(field, v) {
    return v && typeof v === 'object' && v[field] && typeof v[field] === 'object' ? v[field] : v;
}

function deliver(w, v) {
    const s = valueOf(w.field, v);
    if (s === undefined || s === null || w.stopped) return;
    try { w.onValue(s); } catch (e) { w.log(w.name + ': ' + e.message); }
}

function poll(w) {
    const h = w.hub;
    w.timer = null;
    if (w.stopped || !h.proxy || !h.proxy.getValue) return;
    someipq.tick(function () { return h.proxy.getValue(w.field, 3000); })
        .then(function (v) { deliver(w, v); }, function () { /* no answer this time */ })
        .then(function () { if (!w.stopped) w.timer = setTimeout(function () { poll(w); }, w.every); });
}

function start(h, log) {
    h.built = true;
    const attrs = {};
    h.fields.forEach(function (f) { attrs[f] = 'rs'; });
    let cfg;
    try {
        cfg = someipq.config(h.iface, { instances: '1', attributes: attrs });
        someipq.native();
    } catch (e) {
        if (h.fields.length > 1) {
            // one field the catalog lacks: each on its own, so the rest still work
            log(h.iface.split('.').pop() + ': razem nie, osobno (' + e.message + ')');
            hubs.delete(h.key);
            h.watchers.forEach(function (w) {
                const one = hubFor(h.iface + '#' + w.field, h.iface);
                if (one.fields.indexOf(w.field) < 0) one.fields.push(w.field);
                one.watchers.push(w);
                w.hub = one;
            });
            h.fields.forEach(function (f) { start(hubs.get(h.iface + '#' + f), log); });
            return;
        }
        h.watchers.forEach(function (w) { w.log(w.name + ' niedostepne: ' + e.message); });
        return;
    }
    someipq.tick(function () {
        return someipq.native().buildProxy(cfg, '1').then(function (p) { return p.init().then(function () { return p; }); });
    }).then(function (p) {
        h.proxy = p;
        return h.fields.reduce(function (chain, f) {
            return chain.then(function () {
                return someipq.tick(function () {
                    return p.subscribe({ name: f, onReceive: function (v) {
                        h.watchers.forEach(function (w) { if (w.field === f) deliver(w, v); });
                    } });
                }).catch(function () {});
            });
        }, Promise.resolve());
    }).then(function () {
        if (h.proxy) h.watchers.forEach(function (w) { if (!w.stopped && !w.timer) poll(w); });
    }).catch(function (e) { log(h.iface.split('.').pop() + ': ' + (e && e.message ? e.message : e)); });
}

function watch(iface, field, onValue, log, pollMs) {
    const w = {
        field: field, onValue: onValue, log: log, every: pollMs || 5000, timer: null, stopped: false,
        name: iface.split('.').pop() + '.' + field
    };
    let h = hubFor(iface, iface);
    if (h.built) h = hubFor(iface + '#' + field, iface);       // asked for once it is made: a proxy of its own
    if (h.fields.indexOf(field) < 0) h.fields.push(field);
    h.watchers.push(w);
    w.hub = h;
    if (!h.scheduled) {
        h.scheduled = true;
        // the fields asked for in this same turn join the one proxy
        setImmediate(function () { start(hubs.get(h.key) || h, log); });
    }
    return {
        stop: function () {
            w.stopped = true;
            clearTimeout(w.timer);
            const live = w.hub;
            if (live && live.watchers.every(function (x) { return x.stopped; }) && live.proxy && live.proxy.shutdown) {
                try { live.proxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        },
        setPoll: function (ms) {
            if (ms === w.every) return;
            w.every = ms;
            if (w.timer) {
                clearTimeout(w.timer);
                w.timer = setTimeout(function () { poll(w); }, Math.min(ms, 1000));
            }
        }
    };
}

module.exports = { watch: watch };
