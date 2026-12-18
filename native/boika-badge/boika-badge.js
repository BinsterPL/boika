// SPDX-License-Identifier: MIT
// BOIKA badge: a static badge on the BMW MGU (iDrive 7) instrument cluster,
// drawn through robertn's cluster-render service.
//
// Modes (kept in /var/opt/boika-badge.json, set from the iDrive app):
//   always  shown all the time
//   start   shown for startSeconds after the head unit starts, then fades out
//           (the stock media widget comes back once the badge is gone)
//   off     not shown
// The badge brightens in smoothly when shown and dims out when hidden; the
// warm-up bar does the same.
//
// Warm-up bar (warmup, on by default): after a cold start a bar under the
// badge shows the oil temperature (the coolant's if the car sends no oil
// value) until warmThreshold (75 C), then "SILNIK GOTOWY" for 6 s. Not shown
// when the engine is already warm. After a stop (the head unit slept, or the
// oil went cold again) it comes back like at a start, and so does the badge
// in "start" mode.
//
// DPF (dpf, on by default, B47 / B57 diesels only): while the particulate
// filter regenerates, the bar shows "WYPALANIE" and how much soot is burnt;
// then "DPF WYPALONY" (or "WYPALANIE PRZERWANE" when it was cut short) for a
// few seconds. Read-only diagnostics of the engine unit: see dpf.js. A
// regeneration takes the bar's place before the warm-up.
//
// Average consumption (consumption: trip1 | trip2 | off, trip1 by default):
// while the badge or the bar is on the panel the cluster hides its own
// widgets, so the trip computer's average consumption is drawn where its
// consumption widget was (consX / consY), with the live consumption next to it
// (fuel.js), and goes when the panel is released.
//
// Trips (trips.js): fuel and distance of every drive, priced at the fuel price
// set in the app; tyre pressures (a car from above, a low tyre amber, tyres.js),
// the last trip ("14 KM · 7,80 ZŁ") and the battery voltage
// ("AKU 14,2 V", amber when out of 12.0-15.3 V) show under the badge at a start.
//
// Control socket for the iDrive app: /dev/shm/boika-badge/ctl.sock, one JSON
// object per line.
//   app   -> badge   {"cmd":"status"} | {"cmd":"mode","mode":"always"|"start"|"off"}
//                    | {"cmd":"preview"} | {"cmd":"warmup","on":true|false}
//                    | {"cmd":"dpf","on":true|false} | {"cmd":"consumption","value":"trip1"|"trip2"|"off"}
//                    | {"cmd":"price","delta":0.05} | {"cmd":"price","value":6.49}
//                    | {"cmd":"consRate","ms":2000|1000|500}
//   badge -> app     {"ev":"status","mode":...,"shown":true|false,"startSeconds":N,
//                     "warmup":true|false,"warmPhase":...,"oil":N|null,"coolant":N|null,
//                     "panel":{state,reason}|null,"dpf":{on,status,temp,soot,regen,frac,...}}
//
// Options override the file: node boika-badge.js [--x N] [--y N] [--w N] [--h N]
//   [--opacity 0-1] [--mode M] [--start-seconds N] [--warmup on|off]
//   [--warm-threshold N] [--dpf on|off] [--consumption trip1|trip2|off] [--cons-x N] [--cons-y N] [--socket PATH] [--ctl PATH] [--grid]
// --grid also draws a calibration grid (lines every 100 px) until Ctrl+C.
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const zlib = require('zlib');

const PANEL_W = 1920;
const CONFIG = '/var/opt/boika-badge.json';
const MODES = ['always', 'start', 'off'];
const FADE_IN_MS = 1000;       // the badge brightens in over this, eased
const FADE_OUT_MS = 800;
const FADE_STEP_MS = 40;
const PREVIEW_SECONDS = 8;     // how long a preview stays when not in "always"

function log(msg) {
    console.log(new Date().toISOString() + ' ' + msg);
}

function arg(name) {
    const i = process.argv.indexOf('--' + name);
    return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : undefined;
}

function readConfig() {
    try {
        return JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    } catch (e) {
        if (e.code !== 'ENOENT') log('pomijam ' + CONFIG + ': ' + e.message);
        return {};
    }
}

function saveConfig(changes) {
    const c = readConfig();
    Object.keys(changes).forEach(function (k) { c[k] = changes[k]; });
    const tmp = CONFIG + '.tmp';
    try {
        fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n');
        fs.renameSync(tmp, CONFIG);
    } catch (e) {
        log('nie zapisalem ' + CONFIG + ': ' + e.message);
    }
}

const conf = readConfig();

function num(name, key, def) {
    const v = parseFloat(arg(name) !== undefined ? arg(name) : conf[key]);
    return isNaN(v) ? def : v;
}

const image = require('./image.js');

// Default: the badge at 1:1, its visible centre (cx) on the panel's centre,
// letters level with the top speed labels (measured on an F44 cluster).
const W = Math.round(num('w', 'w', image.width));
const H = Math.round(num('h', 'h', image.height));
const K = W / image.width;
const X = Math.round(num('x', 'x', Math.round(PANEL_W / 2 - image.cx * K)));
const Y = Math.round(num('y', 'y', 44));
const OPACITY = Math.max(0, Math.min(1, num('opacity', 'opacity', 1)));
const GRID = process.argv.indexOf('--grid') > 0;

let mode = arg('mode') || conf.mode || 'always';
if (MODES.indexOf(mode) < 0) mode = 'always';
let startSeconds = Math.max(3, Math.round(num('start-seconds', 'startSeconds', 30)));
let warmEnabled = arg('warmup') !== undefined ? arg('warmup') !== 'off' : conf.warmup !== false;
const WARM_TH = Math.round(num('warm-threshold', 'warmThreshold', 75));
const READY_MS = 6000;
const DPF_NOTE_MS = 8000;      // "DPF WYPALONY" / "WYPALANIE PRZERWANE" stays this long
const NOTE_MS = 6000;          // a note under the badge at a start (AKU 14,2 V, the last trip)
const AKU_SETTLE_MS = 8000;    // the alternator's voltage, a moment after the engine started
const AKU_LOW = 12.0;
const AKU_HIGH = 15.3;
const CONS_MODES = ['trip1', 'trip2', 'off'];
let consMode = CONS_MODES.indexOf(arg('consumption') || conf.consumption) >= 0 ? (arg('consumption') || conf.consumption) : 'trip1';
// Everything read from the car beyond the oil temperature; switched in the app (takes a restart).
const carReads = conf.carReads !== false;
// Light by default: the badge (with the oil's warm-up), DPF and the trip computer's
// average; no live figure, trips, battery, tank or tyres. "full": true in the config
// brings those back.
const FULL = conf.full === true;
// The live figure: 'image' (a small image sent at most every 2 s, only when it changes, as in
// 1.9.0), 'text' (cluster text layers: smoother, but new to this car) or 'off'. Set in the app.
const LIVE_MODES = ['image', 'text', 'off'];
const LIVE = LIVE_MODES.indexOf(conf.live) >= 0 ? conf.live : 'image';
// Trip costs (on by default, also in the light version): the fuel rate in the background and
// the engine's state, so a trip ends when the engine is switched off.
const TRIPS = FULL || conf.trips !== false;
const TRIP_NOTE_MS = 10000;
let dpfEnabled = arg('dpf') !== undefined ? arg('dpf') !== 'off' : conf.dpf !== false;

function unpack(part) {
    const px = zlib.inflateSync(Buffer.from(part.data, 'base64'));
    if (px.length !== part.width * part.height * 4) {
        throw new Error('obraz ma zly rozmiar (' + px.length + ' bajtow)');
    }
    return px;
}

// The client ships with cluster-render; use the installed one.
function loadClient() {
    const candidates = [
        path.join(__dirname, 'cluster_render_client.js'),
        '/var/opt/cluster-render/current/cluster_render_client.js'
    ];
    try {
        const base = '/var/opt/cluster-render/versions';
        fs.readdirSync(base).sort(function (a, b) {
            const x = a.split('.'), y = b.split('.');
            for (let i = 0; i < 4; i++) {
                const d = (+y[i] || 0) - (+x[i] || 0);
                if (d) return d;
            }
            return 0;
        }).forEach(function (v) { candidates.push(path.join(base, v, 'cluster_render_client.js')); });
    } catch (e) { /* no versions folder */ }
    for (let i = 0; i < candidates.length; i++) {
        if (fs.existsSync(candidates[i])) {
            log('klient cluster-render: ' + candidates[i]);
            return require(candidates[i]).ClusterRender;
        }
    }
    throw new Error('nie znalazlem cluster_render_client.js (zainstaluj cluster-render z MGU Store)');
}

const ClusterRender = loadClient();
const cr = new ClusterRender('boika_badge', arg('socket'));

function partLayer(part, z, opacity) {
    return cr.image({
        target: 'panel', klass: 'overlay', z: z,
        x: X + Math.round(part.x * K), y: Y,
        w: Math.round(part.width * K), h: H,
        iw: part.width, ih: part.height,
        opacity: opacity, sampling: 'bilinear', visible: 0
    });
}

const stripesPx = unpack(image.stripes);
const textPx = unpack(image.text);
const stripes = partLayer(image.stripes, 11, OPACITY);
const text = partLayer(image.text, 10, 0);

const warmbar = require('./warmbar.js');
const engine = require('./engine.js');
const dpf = require('./dpf.js');
const consView = require('./cons.js');
const trip = require('./trip.js');
const fuel = require('./fuel.js');
const battery = require('./battery.js');
const tripsLib = require('./trips.js');
const field = require('./field.js');
const tyres = require('./tyres.js');
const warmLayer = cr.image({
    target: 'panel', klass: 'overlay', z: 9,
    x: Math.round(PANEL_W / 2 - warmbar.width / 2), y: Y + H + 2,
    w: warmbar.width, h: warmbar.height, iw: warmbar.width, ih: warmbar.height,
    sampling: 'nearest', visible: 0
});

// Where the cluster's consumption widget is (measured on an F44 cluster photo):
// two layers, the live figure and the average, so a new live figure sends only
// its own part to the cluster.
const CONS_X = Math.round(num('cons-x', 'consX', 1490));
const CONS_Y = Math.round(num('cons-y', 'consY', 262));
const CONS_LIVE_MS = 2000;     // the live figure goes to the cluster at most this often (image path)
// How often the engine unit's fuel rate is read while the panel shows (set in the app).
const CONS_READ_CHOICES = [2000, 1000, 500];
let consReadMs = CONS_READ_CHOICES.indexOf(conf.consReadMs) >= 0 ? conf.consReadMs : 2000;
function consPart(y, h) {
    return cr.image({
        target: 'panel', klass: 'overlay', z: 8, x: CONS_X, y: CONS_Y + y,
        w: consView.width, h: h, iw: consView.width, ih: h, sampling: 'nearest', visible: 0
    });
}
// Tyre pressures under the badge, in the bar's place while they show.
const tyreLayer = cr.image({
    target: 'panel', klass: 'overlay', z: 9,
    x: Math.round(PANEL_W / 2 - tyres.width / 2), y: Y + H + 4,
    w: tyres.width, h: tyres.height, iw: tyres.width, ih: tyres.height, sampling: 'nearest', visible: 0
});

const consLive = consPart(0, consView.split);
const consAvg = consPart(consView.split, consView.height - consView.split);
const consLayers = LIVE !== 'off' ? [consLive, consAvg] : [consAvg];

// Where cluster-render has text layers (0.8.11 and later: its hello says text 1),
// the live figure is one: its font goes once, then each change is its string
// alone (about 100 bytes, not a 97 KB image), so it can change smoothly and
// often. A dark copy under it is its outline. Elsewhere the image path stays.
const CONS_TEXT_MS = 500;
// The live figure in green / red by the average (consColour in the config); white by default.
const CONS_COLOUR = conf.consColour === true;      // the shown figure moves toward the reading this often
const consText = { fill: 0, shadow: 0, timer: null, shown: null, str: null, tone: null, label: null, state: null };
const WHITE_RGBA = [0.95, 0.96, 0.97, 1];

function consTextSetup() {
    if (LIVE !== 'text' || consText.fill || !cr.texts || typeof cr.text !== 'function' || typeof cr.font !== 'function') return;
    const font = function (f) {
        return cr.font({ target: 'panel', w: f.w, h: f.h, pixels: f.px, line: f.line, glyphs: f.glyphs });
    };
    const fs = font(consView.textShadow);
    const ff = font(consView.textFont);
    if (!fs || !ff) { log('tekst na zegarach: odmowa czcionki, zostaje obrazek'); return; }
    const rect = {
        target: 'panel', klass: 'overlay', x: CONS_X, y: CONS_Y + consView.textTop,
        w: consView.width, h: consView.textH, max: 8, align: 'center', size: 0, text: '', visible: 0
    };
    consText.shadow = cr.text(Object.assign({}, rect, { font: fs, z: 8, color: [0, 0, 0, 1] }));
    consText.fill = cr.text(Object.assign({}, rect, { font: ff, z: 9, color: WHITE_RGBA }));
    if (!consText.fill || !consText.shadow) { log('tekst na zegarach: odmowa warstwy, zostaje obrazek'); consText.fill = 0; return; }
    consLayers.push(consText.shadow, consText.fill);
    cons.liveKey = null;
    log('spalanie na zywo jako tekst na zegarach');
}

/* After every (re)connect - cluster-render restarts when the store updates it, with
 * this service running: the text layers are made then, hidden, while the panel may
 * already be up, so what should show is shown again and the figure sent anew. */
function consResync() {
    consText.str = null;
    consText.tone = null;
    consText.label = null;
    cons.liveKey = null;
    cons.avgKey = null;
    if (!cons.visible) return;
    consLayers.forEach(function (l) { cr.set(l, { visible: true, opacity: OPACITY }); });
    clearTimeout(consText.timer);
    consText.timer = null;
    consUpdate();
}

let grid = null;
let gridPx = null;
if (GRID) {
    const g = require('./grid.js');
    gridPx = unpack(g);
    grid = cr.image({
        target: 'panel', klass: 'overlay', z: 5,
        x: 0, y: 0, w: PANEL_W, h: 720, iw: g.width, ih: g.height,
        sampling: 'nearest'
    });
    log('tryb siatki: linie co 100 px, Ctrl+C konczy');
}

/* ---- showing and hiding ---- */
let shown = false;
let timers = [];
function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
}

function later(ms, fn) {
    timers.push(setTimeout(fn, ms));
}

function easeInOut(t) {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/* Fades layers from one opacity to another (eased, a step every FADE_STEP_MS),
 * on the given timer list so a later show or hide cancels it. */
function fade(layers, from, to, ms, add, done) {
    const n = Math.max(1, Math.round(ms / FADE_STEP_MS));
    for (let i = 1; i <= n; i++) {
        add(i * FADE_STEP_MS, function () {
            const o = OPACITY * (from + (to - from) * easeInOut(i / n));
            layers.forEach(function (l) { cr.set(l, { opacity: o }); });
            if (i === n && done) done();
        });
    }
}

function show(seconds) {
    clearTimers();
    shown = true;
    [stripes, text].forEach(function (l) { cr.set(l, { opacity: 0, visible: true }); });
    fade([stripes, text], 0, 1, FADE_IN_MS, later);
    if (seconds > 0) later(seconds * 1000, hide);
    consUpdate();
    broadcast();
}

function hide() {
    clearTimers();
    const wasShown = shown;
    shown = false;
    broadcast();
    // With nothing visible the panel is released and the cluster puts its
    // media widget back.
    const off = function () { [stripes, text].forEach(function (l) { cr.set(l, { visible: false }); }); };
    if (wasShown) fade([stripes, text], 1, 0, FADE_OUT_MS, later, off);
    else off();
    consUpdate();
}

function apply(atStart) {
    if (mode === 'always') show(0);
    else if (mode === 'start' && atStart) show(startSeconds);
    else hide();
}

/* ---- warm-up bar ---- */
// phase: wait (no reading yet) -> warming -> ready -> done; done also when the
// first reading is already warm; off while switched off.
const warm = { phase: warmEnabled ? 'wait' : 'off', oil: null, coolant: null, drawn: null, shownTemp: null };
let readyTimer = null;
let temps = null;            // engine.watch(), set at start
let panel = null;            // the cluster's panel slot: { state, reason }, from cluster-render
const POLL_SLOW_MS = 5 * 60000;    // the oil outside the warm-up and with the app closed

/* Reads the temperature often while the bar is up or the app is open. */
function updatePoll() {
    if (!temps) return;
    const busy = warm.phase === 'wait' || warm.phase === 'warming' || warm.phase === 'ready' || clients.length > 0;
    temps.setPoll(busy ? engine.POLL_FAST_MS : POLL_SLOW_MS);
}

/* ---- the bar under the badge: DPF first, then the warm-up ---- */
// It fades in and out like the badge, on its own timers.
let warmTimers = [];
let warmVisible = false;
const dpfUi = { phase: null, timer: null };      // phase: null | 'regen' | 'done' | 'cut'
let dpfState = { status: 'starting' };
let dpfLast = null;                               // { result: 'done' | 'interrupted', at: ms }
let dpfWatch = null;

function warmLater(ms, fn) {
    warmTimers.push(setTimeout(fn, ms));
}

function slotContent() {
    if (dpfEnabled && dpfUi.phase === 'regen') {
        const f = typeof dpfState.frac === 'number' ? Math.round(dpfState.frac * 50) / 50 : null;
        return { dpf: 'regen', frac: f };
    }
    if (dpfEnabled && dpfUi.phase) return { dpf: dpfUi.phase };
    if (notes.cur && notes.cur.tyres) return null;       // the tyre panel takes the bar's place
    if (notes.cur) return notes.cur;
    if (warm.phase === 'ready') return { ready: true };
    if (warm.phase === 'warming') {
        const r = warmReading();
        if (r) return { label: r.label, temp: Math.round(r.temp), threshold: WARM_TH };
    }
    return null;
}

function slotUpdate() {
    const c = slotContent();
    if (c) {
        warmDraw(c);
        if (warmVisible) return;
        warmTimers.forEach(clearTimeout);
        warmTimers = [];
        warmVisible = true;
        cr.set(warmLayer, { opacity: 0, visible: true });
        fade([warmLayer], 0, 1, FADE_IN_MS, warmLater);
    } else if (warmVisible) {
        warmTimers.forEach(clearTimeout);
        warmTimers = [];
        warmVisible = false;
        fade([warmLayer], 1, 0, FADE_OUT_MS, warmLater, function () { cr.set(warmLayer, { visible: false }); });
    }
    tyreUpdate();
    consUpdate();
}

/* ---- tyre pressures ---- */
const tyre = { p: [null, null, null, null], t: [null, null, null, null], lows: [], visible: false, drawn: null, timers: [], wanted: 0, lowKey: '' };
let tyreWatch = null;
let tyreTargetWatch = null;
// Tyres: often after a start until the wheels' sensors answer, then now and then (a slow leak).
const TYRE_FAST_MS = 15000;
const TYRE_SLOW_MS = 15 * 60000;

function tyreLater(ms, fn) {
    tyre.timers.push(setTimeout(fn, ms));
}

function tyreUpdate() {
    const want = !!(notes.cur && notes.cur.tyres) && !(dpfEnabled && dpfUi.phase);
    if (want) {
        const key = JSON.stringify([tyre.p, tyre.lows]);
        if (key !== tyre.drawn) {
            tyre.drawn = key;
            cr.pixels(tyreLayer, null, tyres.render(tyre.p, tyre.lows));
        }
        if (tyre.visible) return;
        tyre.timers.forEach(clearTimeout);
        tyre.timers = [];
        tyre.visible = true;
        cr.set(tyreLayer, { opacity: 0, visible: true });
        fade([tyreLayer], 0, 1, FADE_IN_MS, tyreLater);
    } else if (tyre.visible) {
        tyre.timers.forEach(clearTimeout);
        tyre.timers = [];
        tyre.visible = false;
        fade([tyreLayer], 1, 0, FADE_OUT_MS, tyreLater, function () { cr.set(tyreLayer, { visible: false }); });
    }
}

function onTyrePressure(v) {
    tyre.p = tyres.pressures(v);
    tyre.lows = tyres.low(tyre.p, tyre.t);
    const known = tyre.p.filter(function (x) { return x !== null; }).length;
    const lowKey = tyre.lows.join(',');
    // after a start: once the wheels' sensors have woken (they send only once moving)
    if (known >= 3 || (tyre.wanted && Date.now() - tyre.wanted > 5 * 60000)) {
        tyreWatch.setPoll(TYRE_SLOW_MS);           // the sensors answered (or never will this drive)
        tyreTargetWatch.setPoll(TYRE_SLOW_MS * 2);
    }
    if (tyre.wanted && known >= 3) {
        if (Date.now() - tyre.wanted < 5 * 60000) {
            log('opony: ' + tyre.p.map(function (x) { return x === null ? '--' : x.toFixed(1); }).join(' ') + ' bar' + (lowKey ? ' (za niskie: ' + lowKey + ')' : ''));
            note({ tyres: true, ms: tyre.lows.length ? 15000 : NOTE_MS });
        }
        tyre.wanted = 0;
        tyre.lowKey = lowKey;
    } else if (known >= 3 && lowKey && lowKey !== tyre.lowKey) {
        // a tyre went low while driving: shown at once
        log('opony: za niskie ' + lowKey);
        tyre.lowKey = lowKey;
        note({ tyres: true, ms: 15000 });
    } else if (known >= 3) {
        tyre.lowKey = lowKey;
    }
    if (tyre.visible) tyreUpdate();
    broadcast();
}

function onTyreTarget(v) {
    tyre.t = tyres.targets(v);
    tyre.lows = tyres.low(tyre.p, tyre.t);
}

/* ---- notes at a start: battery voltage, the last trip ---- */
const notes = { cur: null, queue: [], timer: null };

function note(n) {
    notes.queue.push(n);
    if (!notes.cur) nextNote();
}

function nextNote() {
    clearTimeout(notes.timer);
    notes.cur = notes.queue.shift() || null;
    notes.timer = notes.cur ? setTimeout(nextNote, notes.cur.ms || NOTE_MS) : null;
    slotUpdate();
}

function dec(n, d) {
    return n.toFixed(d).replace('.', ',');
}

/* ---- average consumption, while the panel hides the cluster's own ---- */
const cons = {
    trip1: null, trip2: null, unit: 'l/100 km', now: null, standing: true,
    liveKey: null, liveAt: 0, liveTimer: null, avgKey: null, visible: false, timers: []
};
let tripWatch = null;
let fuelWatch = null;

function consLater(ms, fn) {
    cons.timers.push(setTimeout(fn, ms));
}

/* The average shown: the trip computer's; without one, this trip's own figure
 * (from 1 km), else the last trip's. avgFrom says which, for the app. */
let avgFrom = null;
function consValue() {
    const car = consMode === 'trip2' ? cons.trip2 : cons.trip1;
    if (car !== null) { avgFrom = 'auto'; return car; }
    const own = function (t) { return t && t.km >= 1 ? Math.round(t.l / t.km * 1000) / 10 : null; };
    const cur = own(trips.current());
    if (cur !== null) { avgFrom = 'trasa'; return cur; }
    const last = own(trips.last());
    avgFrom = last !== null ? 'ostatnia' : null;
    return last;
}

function consUpdate() {
    const v = consValue();
    const panelUp = consMode !== 'off' && (shown || warmVisible);
    // light: the fuel rate only while the panel shows; full: also in the background for trips
    if (fuelWatch) fuelWatch.rate(panelUp && LIVE !== 'off' ? consReadMs : TRIPS ? 15000 : 0);
    const want = panelUp && (v !== null || (LIVE !== 'off' && cons.now !== null));
    if (want) {
        if (LIVE !== 'off') consDrawLive(false);
        const avgKey = String(v);
        if (avgKey !== cons.avgKey) {
            cons.avgKey = avgKey;
            cr.pixels(consAvg, null, consView.renderAvg(v));
        }
        if (!cons.visible) {
            cons.timers.forEach(clearTimeout);
            cons.timers = [];
            cons.visible = true;
            consLayers.forEach(function (l) { cr.set(l, { opacity: 0, visible: true }); });
            fade(consLayers, 0, 1, FADE_IN_MS, consLater);
        }
    } else if (cons.visible) {
        cons.timers.forEach(clearTimeout);
        cons.timers = [];
        cons.visible = false;
        clearTimeout(cons.liveTimer);
        cons.liveTimer = null;
        clearTimeout(consText.timer);
        consText.timer = null;
        fade(consLayers, 1, 0, FADE_OUT_MS, consLater, function () {
            consLayers.forEach(function (l) { cr.set(l, { visible: false }); });
        });
    }
    if (tripWatch) tripWatch.setPoll(!FULL ? 60000 : want ? 10000 : clients.length ? 15000 : 60000);
}

/* Text mode: the unit as an image (only when it changes), the figure eased
 * toward the reading every CONS_TEXT_MS, its colour by textStyle. */
function consTextTick() {
    consText.timer = null;
    if (!cons.visible) return;
    const target = cons.now;
    // straight to each reading: one update a reading, no in-between steps for the cluster
    consText.shown = target;
    const shown = consText.shown === null ? null : Math.round(consText.shown * 10) / 10;
    const str = consView.fmt(shown);
    if (str !== consText.str) {
        consText.str = str;
        cr.setText(consText.fill, str);
        cr.setText(consText.shadow, str);
    }
    const t = CONS_COLOUR ? consView.tone({ now: shown, standing: cons.standing, avg: consValue() }) : null;
    if (t !== consText.tone) {
        consText.tone = t;
        const c = t === 'green' ? consView.GREEN : t === 'red' ? consView.RED : null;
        cr.textStyle(consText.fill, { color: c ? [c[0] / 255, c[1] / 255, c[2] / 255, 1] : WHITE_RGBA });
    }
    if (cons.standing !== consText.label) {
        consText.label = cons.standing;
        cr.pixels(consLive, null, consView.renderLiveLabel(cons.standing));
    }

}

/* The live figure, sent only when what it shows changes, and at most every
 * CONS_LIVE_MS (a change in between waits for its turn). */
function consDrawLive(now) {
    if (consText.fill) {
        if (!consText.timer) consTextTick();
        return;
    }
    const st = {
        now: cons.now === null ? null : Math.round(cons.now * 10) / 10,
        standing: cons.standing, avg: consValue(), plain: !CONS_COLOUR
    };
    const key = [st.now, st.standing, CONS_COLOUR ? consView.tone(st) : ''].join('|');
    if (key === cons.liveKey) return;
    const wait = cons.liveAt + CONS_LIVE_MS - Date.now();
    if (!now && cons.liveKey !== null && wait > 0) {
        if (!cons.liveTimer) {
            cons.liveTimer = setTimeout(function () {
                cons.liveTimer = null;
                if (cons.visible) consDrawLive(true);
            }, wait);
        }
        return;
    }
    cons.liveKey = key;
    cons.liveAt = Date.now();
    cr.pixels(consLive, null, consView.renderLive(st));
}

function onAvg(a) {
    const changed = a.trip1 !== cons.trip1 || a.trip2 !== cons.trip2;
    cons.trip1 = a.trip1;
    cons.trip2 = a.trip2;
    cons.unit = a.unit;
    consUpdate();
    if (changed) broadcast();
}

function onLive(l) {
    // the engine unit's own rate as read: at a steady speed it matches the cluster's figure
    const now = l.now;
    const lph = l.lph;
    cons.now = now;
    cons.standing = l.standing;
    consUpdate();
    if (!TRIPS) return;                      // no trips: nothing more to do with a reading
    const had = !!trips.current();
    trips.feed(lph, l.kmh, engineRunning, l.t, consView.tone({ now: now, standing: l.standing, avg: consValue() }) === 'green');
    if (!had && trips.current()) driveStart();
    if (clients.length && Date.now() - lastTripBroadcast > 5000) {
        lastTripBroadcast = Date.now();
        broadcast();
    }
}

/* ---- trips, their cost, the battery ---- */
let engineRunning = null;      // from the car: true / false, null when it says nothing
let lastTripBroadcast = 0;
let volts = null;
let akuWanted = 0;             // when a start's voltage note is due (0 = none)
let lastTripShown = null;
let batteryWatch = null;
let tankWatch = null;
let tankLevel = null;           // litres in the tank, from the car
let dpfRegenKm = null;          // distance since the last regeneration, when this one began
let engineWatch = null;
const trips = tripsLib.create(log, function () { broadcast(); });

/* A trip began (the engine runs, or fuel or speed shows it): what the last one cost, then the battery. */
function tripLine(t) {
    return (t.km < 10 ? dec(t.km, 1) : String(Math.round(t.km))) + ' KM · ' + dec(t.cost, 2) + ' ZŁ';
}

/* The last trip's cost under the badge: at the ignition, at a start; not twice within a minute. */
let lastTripNoteAt = 0;
function showLastTrip() {
    const t = trips.last();
    if (!t || Date.now() - lastTripNoteAt < 60000 || Date.now() - t.end > 7 * 86400000) return;
    lastTripNoteAt = Date.now();
    note({ text: tripLine(t), ms: TRIP_NOTE_MS });
}

function driveStart() {
    showLastTrip();
    if (!FULL) return;                       // light: no eco, battery or tyres at a start
    const e = trips.eco(trips.last());
    if (e !== null && Date.now() - lastTripNoteAt < 5000) note({ eko: e });
    akuWanted = Date.now() + AKU_SETTLE_MS;
    tyre.wanted = Date.now();
    tyreWatch.setPoll(TYRE_FAST_MS);
    tyreTargetWatch.setPoll(TYRE_FAST_MS);
    // the battery once the alternator has settled (it is read only now and then otherwise)
    setTimeout(function () { if (batteryWatch) batteryWatch.wake(); }, AKU_SETTLE_MS + 500);
}

function onVolts(v) {
    const changed = v !== null && (volts === null || Math.abs(v - volts) >= 0.05);
    volts = v;
    if (akuWanted && Date.now() - akuWanted > 60000) akuWanted = 0;    // no reading in time: skip it this start
    if (v !== null && akuWanted && Date.now() >= akuWanted) {
        akuWanted = 0;
        const bad = v < AKU_LOW || v > AKU_HIGH;
        log('akumulator: ' + v.toFixed(2) + ' V' + (bad ? ' (uwaga)' : ''));
        note({ text: 'AKU ' + dec(v, 1) + ' V', colour: bad ? 'amber' : null });
    }
    if (changed) broadcast();
}

function onEngineStatus(s) {
    const r = s && s.statusEngineRunDrive;
    const was = engineRunning;
    engineRunning = r === 'MOTOR_LAEUFT' || r === 2 || r === 'MOTOR_STARTET' || r === 1 ? true
        : r === 'MOTOR_AUS' || r === 0 ? false : null;
    if (engineRunning && was === false) {
        if (fuelWatch) fuelWatch.wake();
        if (batteryWatch) batteryWatch.wake();
        if (TRIPS) showLastTrip();
    }
    // switched off (no auto start-stop on this car): the trip ends now and its cost shows at once
    if (TRIPS && engineRunning === false && was === true && trips.current()) {
        const t = trips.end('silnik zgaszony');
        if (t) {
            lastTripNoteAt = Date.now();
            note({ text: tripLine(t), ms: TRIP_NOTE_MS });
        }
        broadcast();
    }
}

function onTank(s) {
    const raw = s && s.fluidLevelFuelTank;
    const l = typeof raw === 'number' && raw > 0 && raw < 255 ? raw : null;
    if (l !== null) trips.tankL(l);
    if (l !== tankLevel) { tankLevel = l; broadcast(); }
}

function setPrice(p) {
    const v = trips.setPrice(p);
    log('cena paliwa: ' + v.toFixed(2) + ' zl/l');
    broadcast();
}

/* ---- average consumption, while the panel hides the cluster's own ---- */

function setConsReadMs(ms) {
    consReadMs = ms;
    saveConfig({ consReadMs: ms });
    log('odczyt spalania co ' + ms + ' ms');
    consUpdate();
    broadcast();
}

function setConsumption(v) {
    consMode = v;
    saveConfig({ consumption: consMode });
    log('srednie spalanie: ' + consMode);
    consUpdate();
    broadcast();
}

function showReady() {
    warm.phase = 'ready';
    clearTimeout(readyTimer);
    readyTimer = setTimeout(function () { warmHide('done'); }, READY_MS);
    slotUpdate();
    broadcast();
}

function warmReading() {
    if (warm.oil !== null) return { label: 'OLEJ', temp: warm.oil };
    if (warm.coolant !== null) return { label: 'PŁYN', temp: warm.coolant };
    return null;
}

function warmDraw(state) {
    const key = JSON.stringify(state);
    if (key === warm.drawn) return;
    warm.drawn = key;
    cr.pixels(warmLayer, null, warmbar.render(state));
}

function warmHide(phase) {
    clearTimeout(readyTimer);
    readyTimer = null;
    warm.phase = phase;
    slotUpdate();
    broadcast();
}

function warmStep() {
    const r = warmReading();
    if (r && warm.phase === 'done' && r.temp <= REARM_BELOW) {
        log('olej znow zimny (' + r.label + ' ' + r.temp + ' C), pasek rozgrzewania gotowy');
        warm.phase = 'wait';
    }
    if (!r || warm.phase === 'off' || warm.phase === 'done' || warm.phase === 'ready') return;
    if (warm.phase === 'wait') {
        if (r.temp >= WARM_TH) {
            log('silnik juz cieply (' + r.label + ' ' + r.temp + ' C), pasek pominiety');
            warm.phase = 'done';
            broadcast();
            return;
        }
        log('zimny start (' + r.label + ' ' + r.temp + ' C), pokazuje pasek rozgrzewania');
        warm.phase = 'warming';
        slotUpdate();
        broadcast();
        return;
    }
    if (r.temp >= WARM_TH) {
        log('silnik gotowy (' + r.label + ' ' + r.temp + ' C)');
        showReady();
    } else {
        slotUpdate();
    }
}

/* ---- DPF ---- */
function dpfNote(phase) {
    clearTimeout(dpfUi.timer);
    dpfUi.phase = phase;
    dpfUi.timer = phase === 'done' || phase === 'cut'
        ? setTimeout(function () { dpfUi.phase = null; slotUpdate(); broadcast(); }, DPF_NOTE_MS) : null;
    slotUpdate();
    broadcast();
}

function onDpfState(st) {
    const was = JSON.stringify(dpfState);
    dpfState = st;
    if (dpfUi.phase === 'regen') slotUpdate();
    if (JSON.stringify(st) !== was) broadcast();
}

function onDpfEvent(e) {
    const km = dpfRegenKm !== null ? Math.round(dpfRegenKm) : null;
    if (e === 'start') { dpfRegenKm = typeof dpfState.sinceKm === 'number' ? dpfState.sinceKm : null; dpfNote('regen'); }
    else if (e === 'done') { dpfLast = { result: 'done', at: Date.now() }; trips.addDpf({ at: Date.now(), result: 'done', km: km }); dpfNote('done'); }
    else if (e === 'interrupted') { dpfLast = { result: 'interrupted', at: Date.now() }; trips.addDpf({ at: Date.now(), result: 'interrupted', km: km }); dpfNote('cut'); }
    else dpfNote(null);
}

function setDpf(on) {
    dpfEnabled = !!on;
    saveConfig({ dpf: dpfEnabled });
    log('wskaznik DPF: ' + (dpfEnabled ? 'wl' : 'wyl'));
    slotUpdate();
    broadcast();
}

/* ---- a new drive without a restart of the head unit ----
 * After a stop of an hour or two the head unit usually sleeps instead of
 * shutting down and wakes with this service still running, so a new drive is
 * seen by: the clock jumping while asleep, no valid temperature for a long
 * time, or (in case neither shows) the oil cold again. */
const WAKE_CHECK_MS = parseInt(process.env.BOIKA_WAKE_CHECK_MS, 10) || 5000;
const WAKE_GAP_MS = parseInt(process.env.BOIKA_WAKE_GAP_MS, 10) || 120000;
const NO_READING_MS = parseInt(process.env.BOIKA_NO_READING_MS, 10) || 10 * 60000;
const REARM_BELOW = WARM_TH - 25;            // oil this cold again = a cold start
let lastTick = Date.now();
let lastValidAt = null;

function newDrive(why) {
    log('nowa jazda (' + why + ')');
    if (warm.phase !== 'off') {
        clearTimeout(readyTimer);
        readyTimer = null;
        warm.phase = 'wait';
        warm.oil = null;                     // values from before the stop are stale
        warm.coolant = null;
        warm.drawn = null;
        slotUpdate();
    }
    if (mode === 'start') show(startSeconds);
    if (dpfWatch) dpfWatch.wake();
    trips.newDrive();
    if (TRIPS) showLastTrip();
    if (fuelWatch) fuelWatch.wake();
    if (batteryWatch) batteryWatch.wake();
    broadcast();
}

const wakeTimer = setInterval(function () {
    const now = Date.now();
    if (now - lastTick > WAKE_GAP_MS) newDrive('wybudzenie po ' + Math.round((now - lastTick) / 60000) + ' min');
    lastTick = now;
}, WAKE_CHECK_MS);

function onTemps(t) {
    if (t.oil !== null || t.coolant !== null) {
        const now = Date.now();
        if (lastValidAt !== null && now - lastValidAt > NO_READING_MS) {
            newDrive('brak odczytu przez ' + Math.round((now - lastValidAt) / 60000) + ' min');
        }
        lastValidAt = now;
    }
    // the engine unit answers again once the car is awake
    if (dpfWatch && warm.coolant === null && t.coolant !== null) dpfWatch.wake();
    warm.oil = t.oil;
    warm.coolant = t.coolant;
    const r = warmReading();
    const shown = r ? Math.round(r.temp) : null;
    if (shown !== warm.shownTemp) {
        warm.shownTemp = shown;
        broadcast();
    }
    warmStep();
}

function setWarmup(on) {
    warmEnabled = !!on;
    saveConfig({ warmup: warmEnabled });
    log('pasek rozgrzewania: ' + (warmEnabled ? 'wl' : 'wyl'));
    if (!warmEnabled) {
        warmHide('off');
    } else if (warm.phase === 'off') {
        warm.phase = 'wait';
        warm.drawn = null;
        const r = warmReading();
        if (r && r.temp >= WARM_TH) {
            // Already warm: show "ready" for a moment, so the switch visibly works.
            log('pasek wlaczony na cieplym silniku (' + r.label + ' ' + r.temp + ' C), potwierdzenie');
            showReady();
            return;
        }
        broadcast();
        warmStep();
    }
}

/* ---- control socket for the iDrive app ---- */
const clients = [];

function status() {
    return {
        ev: 'status', mode: mode, shown: shown, startSeconds: startSeconds,
        warmup: warmEnabled, warmPhase: warm.phase, oil: warm.oil, coolant: warm.coolant,
        panel: panel,
        dpf: Object.assign({ on: dpfEnabled, phase: dpfUi.phase, last: dpfLast }, dpfState),
        consumption: {
            text: consText.fill ? (consText.state || 'ok') : (cr.texts ? 'odmowa' : 'brak (stary cluster-render)'),
            avg: consValue(), avgFrom: avgFrom, readMs: consReadMs, mode: consMode, trip1: cons.trip1, trip2: cons.trip2, unit: cons.unit, now: cons.now, standing: cons.standing, shown: cons.visible },
        carReads: carReads, full: FULL, live: LIVE, tripsOn: TRIPS,
        battery: volts === null ? null : Math.round(volts * 100) / 100,
        trips: {
            price: trips.price(), current: trips.current(), last: trips.last(), totals: trips.totals(),
            eco: trips.ecoStats(), currentEco: trips.eco(trips.current()), lastEco: trips.eco(trips.last())
        },
        tank: { level: tankLevel, size: trips.tankL() },
        tyres: { p: tyre.p, t: tyre.t, low: tyre.lows },
        dpfHistory: trips.dpfHistory()
    };
}

function send(sock, obj) {
    try { sock.write(JSON.stringify(obj) + '\n'); } catch (e) { /* gone */ }
}

function broadcast() {
    clients.forEach(function (c) { send(c, status()); });
    updatePoll();
}

function onCommand(m) {
    if (m.cmd === 'mode' && MODES.indexOf(m.mode) >= 0) {
        log('tryb: ' + m.mode);
        mode = m.mode;
        saveConfig({ mode: mode });
        if (mode === 'always') show(0);
        else if (mode === 'start') show(startSeconds);   // shows what the mode looks like
        else hide();
    } else if (m.cmd === 'preview') {
        show(mode === 'always' ? 0 : PREVIEW_SECONDS);
    } else if (m.cmd === 'warmup') {
        setWarmup(m.on);
    } else if (m.cmd === 'dpf') {
        setDpf(m.on);
    } else if (m.cmd === 'consumption' && CONS_MODES.indexOf(m.value) >= 0) {
        setConsumption(m.value);
    } else if (m.cmd === 'live' && LIVE_MODES.indexOf(m.value) >= 0) {
        if (m.value !== LIVE) {
            saveConfig({ live: m.value });
            log('spalanie chwilowe: ' + m.value + ', restart uslugi');
            setTimeout(function () { stop(75); }, 300);
        }
    } else if (m.cmd === 'carReads' && typeof m.on === 'boolean') {
        if (m.on !== carReads) {
            saveConfig({ carReads: m.on });
            log('odczyty z auta: ' + (m.on ? 'wl' : 'wyl') + ', restart uslugi');
            // systemd starts the service again (Restart=on-failure) with the new setting
            setTimeout(function () { stop(75); }, 300);
        }
    } else if (m.cmd === 'consRate' && CONS_READ_CHOICES.indexOf(m.ms) >= 0) {
        setConsReadMs(m.ms);
    } else if (m.cmd === 'price' && typeof m.delta === 'number') {
        setPrice(trips.price() + m.delta);
    } else if (m.cmd === 'price' && typeof m.value === 'number') {
        setPrice(m.value);
    }
}

function groupGid(name) {
    try {
        const line = fs.readFileSync('/etc/group', 'utf8').split('\n')
            .filter(function (l) { return l.indexOf(name + ':') === 0; })[0];
        if (line) return parseInt(line.split(':')[2], 10);
    } catch (e) { /* no /etc/group */ }
    return -1;
}

function startControl(sockPath) {
    try { fs.mkdirSync(path.dirname(sockPath)); } catch (e) { /* exists */ }
    try { fs.unlinkSync(sockPath); } catch (e) { /* none */ }
    const srv = net.createServer(function (sock) {
        clients.push(sock);
        updatePoll();
        sock.on('error', function () {});
        sock.on('close', function () {
            const i = clients.indexOf(sock);
            if (i >= 0) clients.splice(i, 1);
            updatePoll();
        });
        let buf = '';
        sock.on('data', function (d) {
            buf += d.toString('utf8');
            let i;
            while ((i = buf.indexOf('\n')) >= 0) {
                const line = buf.slice(0, i).trim();
                buf = buf.slice(i + 1);
                if (!line) continue;
                let m;
                try { m = JSON.parse(line); } catch (e) { continue; }
                if (m.cmd && m.cmd !== 'status') onCommand(m);
                send(sock, status());
            }
        });
        send(sock, status());
    });
    srv.on('error', function (e) { log('gniazdo sterujace: ' + e.message); });
    srv.listen(sockPath, function () {
        // The iDrive app runs in group tm_oap_app.
        try {
            const gid = groupGid('tm_oap_app');
            if (gid >= 0) fs.chownSync(sockPath, 0, gid);
            fs.chmodSync(sockPath, parseInt('660', 8));
        } catch (e) {
            log('uprawnienia gniazda: ' + e.message);
        }
        log('gniazdo sterujace: ' + sockPath);
    });
    return srv;
}

/* ---- start ---- */
let firstReady = true;

cr.on('ready', function () {
    log('polaczono z cluster-render: napis ' + W + 'x' + H + ' na x=' + X + ' y=' + Y + ', tryb ' + mode);
    if (grid) cr.pixels(grid, null, gridPx);
    cr.pixels(stripes, null, stripesPx);
    cr.pixels(text, null, textPx);
    consTextSetup();
    consResync();
    if (firstReady) {
        firstReady = false;
        apply(true);
    }
});
cr.on('disconnected', function () { log('rozlaczono, ponawiam'); });
cr.on('layer', function (ref, state, reason) {
    log('warstwa ' + ref + ': ' + state + (reason ? ' (' + reason + ')' : ''));
    if (ref && (ref === consText.fill || ref === consText.shadow) && (ref === consText.fill || state === 'error')) {
        consText.state = state + (reason ? ' (' + reason + ')' : '');
        broadcast();
    }
});
cr.on('target', function (name, state, holder, reason) {
    log('cel ' + name + ': ' + state + (holder && holder !== 'none' ? ' (trzyma ' + holder + ')' : '') +
        (reason ? ' (' + reason + ')' : ''));
    if (name === 'panel') {
        // Shown to the app, so a badge or bar the cluster hides (a warning, a
        // door open) can be told apart from a fault without a shell.
        panel = { state: state, reason: reason || null };
        broadcast();
    }
});
cr.on('refused', function (op, ref, reason) { log('ODMOWA ' + op + (reason ? ': ' + reason : '')); });
cr.on('error', function (e) { log('blad: ' + (e && e.message ? e.message : e)); });

const control = startControl(arg('ctl') || '/dev/shm/boika-badge/ctl.sock');
cr.connect();
temps = engine.watch(onTemps, log);
// "Odczyty z auta: wył." (carReads false): only the badge and the oil's warm-up; nothing
// else asked of the car, no consumption panel - to tell whether the reads make audio stutter.
const IDLE = { stop: function () {}, setPoll: function () {}, rate: function () {}, wake: function () {} };
if (carReads && !FULL) {
    // light: the average once a minute, sent to the cluster only when it changes, and DPF
    log('wersja lekka: napis, olej, DPF, spalanie' + (TRIPS ? ', koszt tras' : ''));
    tripWatch = trip.watch(onAvg, log);
    tripWatch.setPoll(60000);
    batteryWatch = tankWatch = tyreWatch = tyreTargetWatch = IDLE;
    if (LIVE !== 'off' || TRIPS) {
        log('spalanie chwilowe: ' + (LIVE === 'off' ? 'wyl' : LIVE === 'text' ? 'tekst' : 'obrazek') + (TRIPS ? ', koszt tras' : ''));
        fuelWatch = fuel.watch(onLive, log);      // fast while the panel shows, every 15 s for trips
        fuelWatch.rate(TRIPS ? 15000 : 0);
    } else {
        fuelWatch = IDLE;
    }
    // the engine's state, so a trip ends (and shows its cost) when the engine is switched off
    engineWatch = TRIPS ? field.watch('de.bmw.infotainment.vehicle.CDS', 'statusEngineStatus', onEngineStatus, log, 5000) : IDLE;
    dpfWatch = dpf.watch(onDpfState, onDpfEvent, log, {
        pollMs: num('dpf-poll', 'dpfPollMs', 0) || undefined,
        hotMs: num('dpf-hot-poll', 'dpfHotPollMs', 0) || undefined,
        holdMs: num('dpf-hold', 'dpfHoldMs', -1) >= 0 ? num('dpf-hold', 'dpfHoldMs', -1) : undefined
    });
} else if (carReads) {
    tripWatch = trip.watch(onAvg, log);
    fuelWatch = fuel.watch(onLive, log);
    fuelWatch.rate(15000);
    batteryWatch = battery.watch(onVolts, log);
    tankWatch = field.watch('de.bmw.infotainment.KombiIF', 'statusRangeTankStatus', onTank, log, 120000);
    tyreWatch = field.watch('de.bmw.infotainment.vehicle.TPMS', 'statusTyrePressure', onTyrePressure, log, TYRE_SLOW_MS);
    tyreTargetWatch = field.watch('de.bmw.infotainment.vehicle.TPMS', 'statusTargetTyrePressure', onTyreTarget, log, TYRE_SLOW_MS * 2);
    engineWatch = field.watch('de.bmw.infotainment.vehicle.CDS', 'statusEngineStatus', onEngineStatus, log, 60000);
    dpfWatch = dpf.watch(onDpfState, onDpfEvent, log, {
        pollMs: num('dpf-poll', 'dpfPollMs', 0) || undefined,
        hotMs: num('dpf-hot-poll', 'dpfHotPollMs', 0) || undefined,
        holdMs: num('dpf-hold', 'dpfHoldMs', -1) >= 0 ? num('dpf-hold', 'dpfHoldMs', -1) : undefined
    });
} else {
    log('odczyty z auta wylaczone: tylko napis i pasek oleju');
    consMode = 'off';
    tripWatch = fuelWatch = batteryWatch = tankWatch = tyreWatch = tyreTargetWatch = engineWatch = dpfWatch = IDLE;
}
updatePoll();

/* code: the exit code; non-zero makes systemd start the service again (Restart=on-failure). */
function stop(code) {
    clearTimers();
    clearTimeout(readyTimer);
    warmTimers.forEach(clearTimeout);
    clearTimeout(dpfUi.timer);
    clearInterval(wakeTimer);
    temps.stop();
    dpfWatch.stop();
    tripWatch.stop();
    fuelWatch.stop();
    batteryWatch.stop();
    engineWatch.stop();
    tankWatch.stop();
    tyreWatch.stop();
    tyreTargetWatch.stop();
    tyre.timers.forEach(clearTimeout);
    trips.flush();
    clearTimeout(notes.timer);
    cons.timers.forEach(clearTimeout);
    clearTimeout(cons.liveTimer);
    clearTimeout(consText.timer);
    try {
        cr.set(stripes, { visible: false });
        cr.set(text, { visible: false });
        cr.set(warmLayer, { visible: false });
        cr.set(tyreLayer, { visible: false });
        consLayers.forEach(function (l) { cr.set(l, { visible: false }); });
        if (grid) cr.set(grid, { visible: false });
    } catch (e) { /* closing anyway */ }
    control.close();
    cr.close();
    setTimeout(function () { process.exit(typeof code === 'number' ? code : 0); }, 150);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
