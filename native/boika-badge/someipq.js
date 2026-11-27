// SPDX-License-Identifier: MIT
// The car's SOME/IP interfaces for this service, one native call at a time.
//
// Interface configs are generated on the unit by BMW's own IFConfigGenerator,
// loaded from MainApp's firmware bundle, against the unit's catalog - the way
// MainApp's installer does it for apps. The loader follows kit/tools/oapgen/gen.js
// and the call queue kit/runtime/signals.js in cauliflowermossgrape/idrive7-apps
// (MIT, Copyright (c) 2026 cauliflowermossgrape).
//
// signals (proxy, call, on, onAvailable) is what kit/runtime/diag.js expects.
'use strict';

const fs = require('fs');
const path = require('path');

const SOMEIP_NODE = process.env.BOIKA_SOMEIP || '/usr/lib/someip.node';
const CATALOG = process.env.BOIKA_SOMEIP_CATALOG || '/etc/oap/someip/someip-interfaces.json';
const APPMGMT = process.env.OAP_APPMGMT || '/usr/lib/oap-mainapp/src/AppManagement/AppManagement.js';

let someip;
function native() {
    if (!someip) someip = require(SOMEIP_NODE);
    return someip;
}

let generator;
/* BMW's generator, from a local copy next to this file (tests) or from the firmware. */
function loadGenerator() {
    if (generator) return generator;
    const local = path.join(__dirname, 'IFConfigGenerator.js');
    if (fs.existsSync(local)) return (generator = require(local));
    const text = fs.readFileSync(APPMGMT, 'utf8');
    const m = /"someip-interfaces-generator\/IFConfigGenerator(?:\.js)?":(\d+)/.exec(text);
    if (!m) throw new Error('IFConfigGenerator not found in ' + APPMGMT);
    const tail = /,\{\},\[\d+\]\)\s*;?\s*$/;
    if (!tail.test(text)) throw new Error('unexpected AppManagement bundle format');
    // the same bundle with no entry module, so only what is asked for runs
    const bundleReq = new Function('require', 'return ' + text.replace(tail, ',{},[])'))(require);
    return (generator = bundleReq(m[1]));
}

let catalog;
/* The config of one interface; entry = the manifest's proxy entry for it
 * ({ instances, attributes, methods, broadcasts }). */
function config(iface, entry) {
    if (!catalog) catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
    const ifs = loadGenerator().generate(catalog, { proxies: { [iface]: entry }, services: {} });
    const short = iface.split('.').pop();
    const key = Object.keys(ifs).filter(function (k) {
        return k === iface || k.split(/[._]/).pop() === short;
    })[0];
    if (!key) throw new Error('the catalog has no ' + iface);
    return ifs[key];
}

// The native binding deadlocks when its calls run inline next to each other;
// BMW's SDK calls it from a fresh setImmediate tick, one at a time. Two lanes:
// diagnostic requests (urgent) go before proxy set-ups, but never more than
// URGENT_RUN in a row.
const lanes = [[], []];
const URGENT_RUN = 4;
let running = false;
let urgentRun = 0;
function pump() {
    if (running) return;
    const setup = lanes[1].length > 0 && (!lanes[0].length || urgentRun >= URGENT_RUN);
    const job = setup ? lanes[1].shift() : lanes[0].shift();
    if (!job) return;
    urgentRun = setup ? 0 : urgentRun + 1;
    running = true;
    setImmediate(function () {
        let p;
        try { p = Promise.resolve(job.fn()); } catch (e) { p = Promise.reject(e); }
        p.then(job.resolve, job.reject).then(function () { running = false; pump(); });
    });
}
function tick(fn, urgent) {
    return new Promise(function (resolve, reject) {
        lanes[urgent ? 0 : 1].push({ fn: fn, resolve: resolve, reject: reject });
        pump();
    });
}

/* A ready proxy for one interface. */
function build(iface, entry, instance, urgent) {
    const cfg = config(iface, entry);
    const sip = native();
    return tick(function () {
        return sip.buildProxy(cfg, String(instance)).then(function (p) { return p.init().then(function () { return p; }); });
    }, urgent);
}

/* For kit/runtime/diag.js: signals.proxy(iface, instance) etc. */
function signalsFor(entries) {
    return {
        proxy: function (iface, instance) {
            if (!entries[iface]) return Promise.reject(new Error('no manifest entry for ' + iface));
            try { return build(iface, entries[iface], instance, true); } catch (e) { return Promise.reject(e); }
        },
        call: function (p, method, params, timeoutMs) {
            return tick(function () { return p.callMethod(method, params || {}, timeoutMs || 5000); }, true);
        },
        on: function (p, name, fn, log) {
            return tick(function () {
                return p.subscribe({ name: name, onReceive: function (v) {
                    try { fn(v); } catch (e) { if (log && log.warn) log.warn(name + ': ' + e); }
                } });
            }, true);
        },
        onAvailable: function (p, fn) {
            return tick(function () {
                try { return p.subscribeToAvailability(function (a) { fn(!!a); }); } catch (e) { return null; }
            }, true).catch(function () { return null; });
        }
    };
}

module.exports = { config: config, tick: tick, build: build, signalsFor: signalsFor, native: native };
