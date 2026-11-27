// SPDX-License-Identifier: MIT
// Draws the average consumption panel ("ŚREDNIE SPALANIE  ∅ 7,4  l/100 km") into
// an RGBA buffer (straight alpha), in the place of the cluster's own consumption
// widget, which the cluster hides while the badge is on the panel.
'use strict';

const zlib = require('zlib');
const gfx = require('./consgfx.js');

const W = gfx.width;
const H = gfx.height;
const VALUE = [242, 244, 248];
const SYM = [170, 176, 188];
const SYM_GAP = 8;

const unpack = function (s) { return zlib.inflateSync(Buffer.from(s, 'base64')); };
const bases = {};
Object.keys(gfx.bases).forEach(function (u) { bases[u] = unpack(gfx.bases[u]); });
const big = Object.assign({ px: unpack(gfx.big.data) }, gfx.big);
const sym = Object.assign({ px: unpack(gfx.sym.data) }, gfx.sym);

function over(buf, x, y, c, a) {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round((c[k] * sa + buf[i + k] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}

function width(atlas, s) {
    let w = 0;
    for (const ch of s) w += (atlas.glyphs[ch] || [0, 0, 0])[2];
    return w;
}

/* Draws s with its baseline at y; x is the left edge of the first glyph's cell. */
function draw(buf, atlas, s, x, y, colour) {
    const top = y - atlas.baseline;
    for (const ch of s) {
        const g = atlas.glyphs[ch];
        if (!g) continue;
        for (let yy = 0; yy < atlas.height; yy++) {
            for (let xx = 0; xx < g[1]; xx++) {
                const a = atlas.px[yy * atlas.width + g[0] + xx];
                if (a) over(buf, x + xx - 1, top + yy, colour, a);
            }
        }
        x += g[2];
    }
}

/* value in the car's unit (a number, or null for "--"); unit: 'l/100 km' | 'km/l' | 'mpg'. */
function render(value, unit) {
    const buf = Buffer.from(bases[unit] || bases['l/100 km']);
    const s = typeof value === 'number' ? value.toFixed(1).replace('.', ',') : '--';
    const sw = width(sym, '∅') + SYM_GAP;
    const x0 = Math.round((W - (width(big, s) + sw)) / 2);
    draw(buf, sym, '∅', x0, gfx.baseline, SYM);
    draw(buf, big, s, x0 + sw, gfx.baseline, VALUE);
    return buf;
}

module.exports = { render: render, width: W, height: H };
