// SPDX-License-Identifier: MIT
// Engine temperatures from the car, for the warm-up bar.
//
// The SOME/IP config of de.bmw.infotainment.vehicle.CDS is generated on the
// unit by BMW's own IFConfigGenerator, loaded from MainApp's firmware bundle,
// against the unit's catalog - the way MainApp's installer does it for apps.
// That loader follows kit/tools/oapgen/gen.js in
// cauliflowermossgrape/idrive7-apps (MIT, Copyright (c) 2026 cauliflowermossgrape);
// field names and scaling follow that repo's car_vitals app.
//
// watch(onTemps, log) calls onTemps({ oil, coolant }) in degrees C (null when
// the car sends none) on every change, and returns { stop() }.
'use strict';

const fs = require('fs');
const path = require('path');

const SOMEIP_NODE = process.env.BOIKA_SOMEIP || '/usr/lib/someip.node';
const CATALOG = process.env.BOIKA_SOMEIP_CATALOG || '/etc/oap/someip/someip-interfaces.json';
const APPMGMT = process.env.OAP_APPMGMT || '/usr/lib/oap-mainapp/src/AppManagement/AppManagement.js';
const IFACE = 'de.bmw.infotainment.vehicle.CDS';
const FIELD = 'statusEngineTemperature';
const INVALID = 255;
const OFFSET = -48;          // BMW's scaling: raw - 48 = degrees C

/* BMW's generator, from a local copy next to this file (tests) or from the firmware. */
function loadGenerator() {
    const local = path.join(__dirname, 'IFConfigGenerator.js');
    if (fs.existsSync(local)) return require(local);
    const text = fs.readFileSync(APPMGMT, 'utf8');
    const m = /"someip-interfaces-generator\/IFConfigGenerator(?:\.js)?":(\d+)/.exec(text);
    if (!m) throw new Error('IFConfigGenerator not found in ' + APPMGMT);
    const tail = /,\{\},\[\d+\]\)\s*;?\s*$/;
    if (!tail.test(text)) throw new Error('unexpected AppManagement bundle format');
    // the same bundle with no entry module, so only what is asked for runs
    const bundleReq = new Function('require', 'return ' + text.replace(tail, ',{},[])'))(require);
    return bundleReq(m[1]);
}

function cdsConfig() {
    const db = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
    const manifest = {
        proxies: { [IFACE]: { instances: '1', attributes: { [FIELD]: 'rs' } } },
        services: {}
    };
    const ifs = loadGenerator().generate(db, manifest);
    const key = Object.keys(ifs).filter(function (k) { return k === IFACE || /vehicle[._]CDS$/.test(k); })[0];
    if (!key) throw new Error('the catalog has no ' + IFACE);
    return ifs[key];
}

/* The native binding wants its calls on a fresh tick, one at a time. */
function tick(fn) {
    return new Promise(function (resolve, reject) {
        setImmediate(function () {
            try { Promise.resolve(fn()).then(resolve, reject); } catch (e) { reject(e); }
        });
    });
}

function degrees(raw) {
    return typeof raw === 'number' && raw !== INVALID ? raw + OFFSET : null;
}

function watch(onTemps, log) {
    let proxy = null;
    let stopped = false;
    const handle = function (v) {
        const s = v && typeof v === 'object' && v[FIELD] && typeof v[FIELD] === 'object' ? v[FIELD] : v;
        if (!s || typeof s !== 'object' || stopped) return;
        onTemps({ oil: degrees(s.temperatureEngineOilDrive), coolant: degrees(s.temperatureEngineDrive) });
    };
    let someip;
    let cfg;
    try {
        someip = require(SOMEIP_NODE);
        cfg = cdsConfig();
    } catch (e) {
        log('temperatura silnika niedostepna: ' + e.message);
        return { stop: function () {} };
    }
    tick(function () { return someip.buildProxy(cfg, '1').then(function (p) { return p.init().then(function () { return p; }); }); })
        .then(function (p) {
            proxy = p;
            log('temperatura silnika: subskrybuje ' + IFACE + '.' + FIELD);
            return tick(function () { return p.subscribe({ name: FIELD, onReceive: handle }); })
                .then(function () {
                    if (!p.getValue) return null;
                    return tick(function () { return p.getValue(FIELD, 3000); }).then(handle);
                });
        })
        .catch(function (e) { log('temperatura silnika: ' + (e && e.message ? e.message : e)); });
    return {
        stop: function () {
            stopped = true;
            if (proxy && proxy.shutdown) {
                try { proxy.shutdown(); } catch (e) { /* closing anyway */ }
            }
        }
    };
}

module.exports = { watch: watch, degrees: degrees };
