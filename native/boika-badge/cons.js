// SPDX-License-Identifier: MIT
// Draws the consumption panel into an RGBA buffer (straight alpha), in the place
// of the cluster's own consumption widget, which the cluster hides while the
// badge is on the panel:
//
//      TERAZ  |  ŚREDNIO          (POSTÓJ l/h when standing)
//       5,2   |    7,4
//      [===-] |   M stripes       live value on a 0-20 bar in M colours
//         l/100 km
'use strict';

const zlib = require('zlib');
const gfx = require('./consgfx.js');

const W = gfx.width;
const H = gfx.height;
const VALUE = [242, 244, 248];
const GREY = [160, 166, 178];
const M_COLOURS = [[0, 166, 230], [22, 58, 140], [226, 32, 44]];
const BAR_MAX = 20;            // l/100 km (l/h when standing) for a full bar

const unpack = function (s) { return zlib.inflateSync(Buffer.from(s, 'base64')); };
const base = unpack(gfx.base);
const big = Object.assign({ px: unpack(gfx.big.data) }, gfx.big);
const labels = {};
Object.keys(gfx.labels).forEach(function (k) { labels[k] = Object.assign({ px: unpack(gfx.labels[k].data) }, gfx.labels[k]); });

function over(buf, x, y, c, a) {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round((c[k] * sa + buf[i + k] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}

function textWidth(s) {
    let w = 0;
    for (const ch of s) w += (big.glyphs[ch] || [0, 0, 0])[2];
    return w;
}

/* s centred on cx, baseline at y. */
function drawValue(buf, s, cx, y) {
    let x = Math.round(cx - textWidth(s) / 2);
    const top = y - big.baseline;
    for (const ch of s) {
        const g = big.glyphs[ch];
        if (!g) continue;
        for (let yy = 0; yy < big.height; yy++) {
            for (let xx = 0; xx < g[1]; xx++) {
                const a = big.px[yy * big.width + g[0] + xx];
                if (a) over(buf, x + xx - 1, top + yy, VALUE, a);
            }
        }
        x += g[2];
    }
}

function drawLabel(buf, l, cx, y) {
    const x0 = Math.round(cx - l.width / 2);
    const top = y - l.baseline;
    for (let yy = 0; yy < l.height; yy++) {
        for (let xx = 0; xx < l.width; xx++) {
            const a = l.px[yy * l.width + xx];
            if (a) over(buf, x0 + xx, top + yy, GREY, a);
        }
    }
}

function mColour(t) {
    const s = Math.max(0, Math.min(1, t)) * (M_COLOURS.length - 1);
    const i = Math.min(M_COLOURS.length - 2, Math.floor(s));
    const f = s - i;
    return M_COLOURS[i].map(function (c, k) { return Math.round(c + (M_COLOURS[i + 1][k] - c) * f); });
}

function fmt(v) {
    if (typeof v !== 'number') return '--';
    if (v >= 99.95) return '99+';
    return v.toFixed(1).replace('.', ',');
}

/* state: { now: number|null, standing: bool, avg: number|null } */
function render(state) {
    const buf = Buffer.from(base);
    drawLabel(buf, state.standing ? labels.idle : labels.now, gfx.col1, gfx.labelY);
    drawValue(buf, fmt(state.now), gfx.col1, gfx.baseline);
    drawValue(buf, fmt(state.avg), gfx.col2, gfx.baseline);
    if (typeof state.now === 'number') {
        const b = gfx.bar;
        const fill = b[0] + Math.round((b[1] - b[0]) * Math.max(0, Math.min(1, state.now / BAR_MAX)));
        for (let x = b[0]; x < fill; x++) {
            const c = mColour((x - b[0]) / (b[1] - b[0]));
            for (let y = b[2]; y <= b[3]; y++) over(buf, x, y, c, 255);
        }
    }
    return buf;
}

module.exports = { render: render, width: W, height: H };
