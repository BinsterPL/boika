// SPDX-License-Identifier: MIT
// Trips and what they cost: fuel (the engine unit's rate, l/h) and distance (the
// car's speed) added up every read, priced at the fuel price set in the iDrive
// app. Kept in /var/opt/boika-trips.json:
//   { price, priceSet, current: trip | null, last: trip | null, days: { 'YYYY-MM-DD': { km, l, cost, driveMs, ecoMs } },
//     ecoBest, tankL, dpf: [{ at, result: 'done' | 'interrupted', km }] }
//   trip = { start, end, km, l, cost, driveMs, ecoMs }
// Eco: the share of the driving time (at 5 km/h or more) with the live consumption
// clearly under the average (cons.js tone() 'green'); a trip's eco is ecoMs / driveMs.
// A trip ends when the engine has been off for END_MS (an auto start-stop stop
// is shorter), or when a new drive is seen (the head unit slept).
'use strict';

const fs = require('fs');

const FILE = process.env.BOIKA_TRIPS || '/var/opt/boika-trips.json';
const END_MS = parseInt(process.env.BOIKA_TRIP_END_MS, 10) || 3 * 60000;
const MAX_STEP_MS = 20000;       // a longer gap between reads adds nothing (asleep, link lost)
const SAVE_MS = 60000;
const KEEP_DAYS = 62;
const MIN_KM = 0.3;              // shorter is no trip (moved in the drive, started and stopped)
const DEFAULT_PRICE = 7.07;
const DEFAULT_TANK_L = 42;       // F44 218d; raised to the most the car ever reported in the tank
const ECO_MIN_MS = 3 * 60000;    // shorter driving gives no eco record
const DPF_KEEP = 10;      // diesel in Poland, Nov 2026; set in the app

function dayKey(ms) {
    const d = new Date(ms);
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function round(n, d) {
    const k = Math.pow(10, d);
    return Math.round(n * k) / k;
}

/* A trip's eco share in %, or null without enough driving. */
function eco(t) {
    return t && t.driveMs >= 30000 ? Math.round(100 * (t.ecoMs || 0) / t.driveMs) : null;
}

function create(log, onClosed) {
    let st = { price: DEFAULT_PRICE, current: null, last: null, days: {}, ecoBest: null, tankL: DEFAULT_TANK_L, dpf: [] };
    try {
        const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        if (j && typeof j === 'object') st = Object.assign(st, j);
    } catch (e) {
        if (e.code !== 'ENOENT') log('trasy: pomijam ' + FILE + ': ' + e.message);
    }
    let lastT = null;
    let offSince = null;
    let dirty = false;
    let savedAt = 0;

    function save(force) {
        if (!dirty && !force) return;
        const now = Date.now();
        if (!force && now - savedAt < SAVE_MS) return;
        try {
            fs.writeFileSync(FILE + '.tmp', JSON.stringify(st));
            fs.renameSync(FILE + '.tmp', FILE);
            savedAt = now;
            dirty = false;
        } catch (e) {
            log('trasy: nie zapisalem ' + FILE + ': ' + e.message);
        }
    }

    function close(why) {
        const t = st.current;
        st.current = null;
        lastT = null;
        offSince = null;
        if (!t) return;
        if (t.km < MIN_KM) { dirty = true; save(true); return; }
        t.cost = round(t.l * st.price, 2);
        t.km = round(t.km, 2);
        t.l = round(t.l, 3);
        st.last = t;
        const k = dayKey(t.start);
        const d = st.days[k] || { km: 0, l: 0, cost: 0 };
        d.km = round(d.km + t.km, 2);
        d.l = round(d.l + t.l, 3);
        d.cost = round(d.cost + t.cost, 2);
        d.driveMs = (d.driveMs || 0) + (t.driveMs || 0);
        d.ecoMs = (d.ecoMs || 0) + (t.ecoMs || 0);
        const e = eco(t);
        if (e !== null && t.driveMs >= ECO_MIN_MS && (st.ecoBest === null || e > st.ecoBest)) st.ecoBest = e;
        st.days[k] = d;
        const keys = Object.keys(st.days).sort();
        while (keys.length > KEEP_DAYS) delete st.days[keys.shift()];
        log('trasa zakonczona (' + why + '): ' + t.km.toFixed(1) + ' km, ' + t.l.toFixed(2) + ' l, ' + t.cost.toFixed(2) + ' zl');
        dirty = true;
        save(true);
        if (onClosed) { try { onClosed(t); } catch (e) { log('trasy: ' + e.message); } }
    }

    // A price never set in the app follows the default (it was 6.50 before).
    if (!st.priceSet) st.price = DEFAULT_PRICE;

    // A trip left open by a restart of this service goes on if it was recent.
    if (st.current && Date.now() - (st.current.end || 0) > END_MS) close('stara');

    return {
        /* One read: lph (l/h) and kmh (km/h) as read now (null = none), running: the
         * engine's state from the car (true / false / null when unknown). */
        feed: function (lph, kmh, running, t, green) {
            const on = running === true || (running !== false && ((lph || 0) > 0.05 || (kmh || 0) > 1));
            if (!on) {
                if (st.current && offSince === null) offSince = t;
                if (st.current && t - offSince >= END_MS) close('silnik zgaszony');
                lastT = null;
                return;
            }
            offSince = null;
            if (!st.current) {
                st.current = { start: t, end: t, km: 0, l: 0, cost: 0, driveMs: 0, ecoMs: 0 };
                log('trasa: start');
            }
            if (lastT !== null) {
                const dt = Math.min(t - lastT, MAX_STEP_MS);
                const c = st.current;
                if (typeof lph === 'number') c.l += lph * dt / 3600000;
                if (typeof kmh === 'number') c.km += kmh * dt / 3600000;
                if ((kmh || 0) >= 5) {
                    c.driveMs += dt;
                    if (green) c.ecoMs = (c.ecoMs || 0) + dt;
                }
                c.end = t;
                c.cost = round(c.l * st.price, 2);
                dirty = true;
            }
            lastT = t;
            save(false);
        },
        /* The head unit slept or the car was off a long time. */
        newDrive: function () { close('nowa jazda'); },
        /* The engine was switched off: the trip ends now; returns it (null: none or too short). */
        end: function (why) {
            const before = st.last;
            close(why);
            return st.last !== before ? st.last : null;
        },
        flush: function () { save(true); },
        price: function () { return st.price; },
        setPrice: function (p) {
            st.price = Math.max(1, Math.min(20, round(p, 2)));
            st.priceSet = true;
            dirty = true;
            save(true);
            return st.price;
        },
        current: function () { return st.current; },
        last: function () { return st.last; },
        eco: eco,
        /* { week: % or null, best: % or null } */
        ecoStats: function () {
            const now = Date.now();
            let drive = 0;
            let green = 0;
            for (let i = 0; i < 7; i++) {
                const d = st.days[dayKey(now - i * 86400000)];
                if (d) { drive += d.driveMs || 0; green += d.ecoMs || 0; }
            }
            const c = st.current;
            if (c) { drive += c.driveMs || 0; green += c.ecoMs || 0; }
            return { week: drive >= 60000 ? Math.round(100 * green / drive) : null, best: st.ecoBest };
        },
        /* The tank's size: the most ever reported in it, at least the F44's 42 l. */
        tankL: function (level) {
            if (typeof level === 'number' && level > st.tankL && level < 100) {
                st.tankL = Math.round(level);
                dirty = true;
                save(true);
                log('bak: pojemnosc ' + st.tankL + ' l');
            }
            return st.tankL;
        },
        addDpf: function (entry) {
            st.dpf = (st.dpf || []).concat([entry]).slice(-DPF_KEEP);
            dirty = true;
            save(true);
        },
        dpfHistory: function () { return (st.dpf || []).slice(-3).reverse(); },
        /* The engine unit's fuel rate times this is the car's own figure (learned in fuelcal.js). */
        fuelK: function () { return typeof st.fuelK === 'number' ? st.fuelK : 1; },
        fuelKLearned: function () { return st.fuelKN || 0; },
        setFuelK: function (k, n) {
            st.fuelK = Math.round(k * 1000) / 1000;
            st.fuelKN = n;
            dirty = true;
            save(true);
        },
        /* { today, week, month }: each { km, l, cost }, the trip going on included. */
        totals: function () {
            const now = Date.now();
            const sum = function (days) {
                const out = { km: 0, l: 0, cost: 0 };
                for (let i = 0; i < days; i++) {
                    const d = st.days[dayKey(now - i * 86400000)];
                    if (d) { out.km += d.km; out.l += d.l; out.cost += d.cost; }
                }
                const c = st.current;
                if (c && c.km >= MIN_KM) { out.km += c.km; out.l += c.l; out.cost += c.l * st.price; }
                return { km: round(out.km, 1), l: round(out.l, 2), cost: round(out.cost, 2) };
            };
            return { today: sum(1), week: sum(7), month: sum(30) };
        }
    };
}

module.exports = { create: create, dayKey: dayKey, eco: eco };
