// SPDX-License-Identifier: MIT
// BOIKA badge: a static badge on the BMW MGU (iDrive 7) instrument cluster,
// drawn through robertn's cluster-render service.
//
// Modes (kept in /var/opt/boika-badge.json, set from the iDrive app):
//   always  shown all the time
//   start   shown for startSeconds after the head unit starts, then fades out
//           (the stock media widget comes back once the badge is gone)
//   off     not shown
// Each showing plays the welcome animation: the M stripes slide in from the
// left, then the lettering fades in.
//
// Control socket for the iDrive app: /dev/shm/boika-badge/ctl.sock, one JSON
// object per line.
//   app   -> badge   {"cmd":"status"} | {"cmd":"mode","mode":"always"|"start"|"off"}
//                    | {"cmd":"preview"}
//   badge -> app     {"ev":"status","mode":...,"shown":true|false,"startSeconds":N}
//
// Options override the file: node boika-badge.js [--x N] [--y N] [--w N] [--h N]
//   [--opacity 0-1] [--mode M] [--start-seconds N] [--socket PATH] [--ctl PATH] [--grid]
// --grid also draws a calibration grid (lines every 100 px) until Ctrl+C.
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const zlib = require('zlib');

const PANEL_W = 1920;
const CONFIG = '/var/opt/boika-badge.json';
const MODES = ['always', 'start', 'off'];
const SLIDE_PX = 150;          // stripes start this far left of their place
const SLIDE_MS = 700;
const TEXT_DELAY_MS = 350;     // lettering starts fading in after this
const TEXT_FADE_MS = 600;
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
let slide = 0;

function clearTimers() {
    timers.forEach(clearTimeout);
    timers = [];
}

function later(ms, fn) {
    timers.push(setTimeout(fn, ms));
}

function show(seconds) {
    clearTimers();
    if (slide) { cr.stop(stripes, slide); slide = 0; }
    shown = true;
    cr.set(text, { opacity: 0, visible: true });
    cr.set(stripes, { opacity: OPACITY, visible: true });
    slide = cr.animate(stripes, {
        property: 'translate',
        keys: '0:' + (-SLIDE_PX) + ',0,0 ' + SLIDE_MS + ':0,0,0',
        interp: cr.curves ? 'ease_out' : 'linear'
    });
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
        later(TEXT_DELAY_MS + Math.round(TEXT_FADE_MS * i / steps), function () {
            cr.set(text, { opacity: OPACITY * i / steps });
        });
    }
    // Stopped once played, so a scene published again later (after a
    // warning, say) does not replay the slide.
    later(SLIDE_MS + 300, function () {
        if (slide) { cr.stop(stripes, slide); slide = 0; }
    });
    if (seconds > 0) later(seconds * 1000, hide);
    broadcast();
}

function hide() {
    clearTimers();
    if (slide) { cr.stop(stripes, slide); slide = 0; }
    shown = false;
    // With nothing visible the panel fades out by itself and is released, and
    // the cluster puts its media widget back.
    cr.set(stripes, { visible: false });
    cr.set(text, { visible: false });
    broadcast();
}

function apply(atStart) {
    if (mode === 'always') show(0);
    else if (mode === 'start' && atStart) show(startSeconds);
    else hide();
}

/* ---- control socket for the iDrive app ---- */
const clients = [];

function status() {
    return { ev: 'status', mode: mode, shown: shown, startSeconds: startSeconds };
}

function send(sock, obj) {
    try { sock.write(JSON.stringify(obj) + '\n'); } catch (e) { /* gone */ }
}

function broadcast() {
    clients.forEach(function (c) { send(c, status()); });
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
        sock.on('error', function () {});
        sock.on('close', function () {
            const i = clients.indexOf(sock);
            if (i >= 0) clients.splice(i, 1);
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
    if (firstReady) {
        firstReady = false;
        apply(true);
    }
});
cr.on('disconnected', function () { log('rozlaczono, ponawiam'); });
cr.on('layer', function (ref, state, reason) {
    log('warstwa ' + ref + ': ' + state + (reason ? ' (' + reason + ')' : ''));
});
cr.on('target', function (name, state, holder, reason) {
    log('cel ' + name + ': ' + state + (holder && holder !== 'none' ? ' (trzyma ' + holder + ')' : '') +
        (reason ? ' (' + reason + ')' : ''));
});
cr.on('refused', function (op, ref, reason) { log('ODMOWA ' + op + (reason ? ': ' + reason : '')); });
cr.on('error', function (e) { log('blad: ' + (e && e.message ? e.message : e)); });

const control = startControl(arg('ctl') || '/dev/shm/boika-badge/ctl.sock');
cr.connect();

function stop() {
    clearTimers();
    try {
        cr.set(stripes, { visible: false });
        cr.set(text, { visible: false });
        if (grid) cr.set(grid, { visible: false });
    } catch (e) { /* closing anyway */ }
    control.close();
    cr.close();
    setTimeout(function () { process.exit(0); }, 150);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
