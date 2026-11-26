// SPDX-License-Identifier: MIT
// BOIKA badge: a static image layer on the BMW MGU (iDrive 7) instrument
// cluster, drawn through robertn's cluster-render service.
//
// Position and size: command-line options, else /var/opt/boika-badge.json
// (kept across updates), else the defaults below (top centre).
//   node boika-badge.js [--x N] [--y N] [--w N] [--h N] [--opacity 0-1] [--socket PATH] [--grid]
//   /var/opt/boika-badge.json: {"x": 799, "y": 44, "w": 326, "h": 68, "opacity": 1}
// --grid also draws a calibration grid over the whole cluster (lines every
// 100 px, labelled in panel pixels) until stopped with Ctrl+C.
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PANEL_W = 1920;
const CONFIG = '/var/opt/boika-badge.json';

function log(msg) {
    console.log(new Date().toISOString() + ' ' + msg);
}

function arg(name) {
    const i = process.argv.indexOf('--' + name);
    return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : undefined;
}

let conf = {};
try {
    conf = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
    log('ustawienia z ' + CONFIG);
} catch (e) {
    if (e.code !== 'ENOENT') log('pomijam ' + CONFIG + ': ' + e.message);
}

function num(name, def) {
    const v = parseFloat(arg(name) !== undefined ? arg(name) : conf[name]);
    return isNaN(v) ? def : v;
}

const image = require('./image.js');

// Default: the image at 1:1, its visible centre (cx) on the panel's centre,
// letters level with the top speed labels (measured on an F44 cluster).
const W = Math.round(num('w', image.width));
const H = Math.round(num('h', image.height));
const X = Math.round(num('x', Math.round(PANEL_W / 2 - (image.cx || image.width / 2) * W / image.width)));
const Y = Math.round(num('y', 44));
const GRID = process.argv.indexOf('--grid') > 0;
const OPACITY = Math.max(0, Math.min(1, num('opacity', 1)));
const rgba = zlib.inflateSync(Buffer.from(image.data, 'base64'));
if (rgba.length !== image.width * image.height * 4) {
    log('blad: obraz ma zly rozmiar (' + rgba.length + ' bajtow)');
    process.exit(1);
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

const badge = cr.image({
    target: 'panel', klass: 'overlay', z: 10,
    x: X, y: Y, w: W, h: H, iw: image.width, ih: image.height,
    opacity: OPACITY, sampling: 'bilinear'
});

let grid = null;
let gridRgba = null;
if (GRID) {
    const g = require('./grid.js');
    gridRgba = zlib.inflateSync(Buffer.from(g.data, 'base64'));
    grid = cr.image({
        target: 'panel', klass: 'overlay', z: 5,
        x: 0, y: 0, w: PANEL_W, h: 720, iw: g.width, ih: g.height,
        sampling: 'nearest'
    });
    log('tryb siatki: linie co 100 px, Ctrl+C konczy');
}

cr.on('ready', function () {
    log('polaczono z cluster-render, napis ' + W + 'x' + H + ' na x=' + X + ' y=' + Y);
    if (grid) cr.pixels(grid, null, gridRgba);
    cr.pixels(badge, null, rgba);
});
cr.on('disconnected', function () { log('rozlaczono, ponawiam'); });
cr.on('layer', function (ref, state, reason) { log('warstwa: ' + state + (reason ? ' (' + reason + ')' : '')); });
cr.on('target', function (name, state, holder, reason) {
    log('cel ' + name + ': ' + state + (holder && holder !== 'none' ? ' (trzyma ' + holder + ')' : '') +
        (reason ? ' (' + reason + ')' : ''));
});
cr.on('refused', function (op, ref, reason) { log('ODMOWA ' + op + (reason ? ': ' + reason : '')); });
cr.on('error', function (e) { log('blad: ' + (e && e.message ? e.message : e)); });

cr.connect();

function stop() {
    try {
        cr.set(badge, { visible: false });
        if (grid) cr.set(grid, { visible: false });
    } catch (e) { /* closing anyway */ }
    cr.close();
    setTimeout(function () { process.exit(0); }, 150);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
