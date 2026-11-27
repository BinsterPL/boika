// SPDX-License-Identifier: MIT
// Draws the consumption panel into an RGBA buffer (straight alpha), in the place
// of the cluster's own consumption widget, which the cluster hides while the
// badge is on the panel. No box, like the cluster's own figures:
//
//          18,0
//     l/100 km  teraz        (l/h  postój when standing)
//        ▬▬▬▬▬▬▬▬            M stripes
//         ∅ 7,4
//        średnio
'use strict';

const zlib = require('zlib');
const gfx = require('./consgfx.js');

const W = gfx.width;
const H = gfx.height;

const unpack = function (s) { return zlib.inflateSync(Buffer.from(s, 'base64')); };
const base = unpack(gfx.base);
const big = Object.assign({ px: unpack(gfx.big.data) }, gfx.big);
const mid = Object.assign({ px: unpack(gfx.mid.data) }, gfx.mid);
const labels = {};
Object.keys(gfx.labels).forEach(function (k) { labels[k] = Object.assign({ px: unpack(gfx.labels[k].data) }, gfx.labels[k]); });

/* Source-over of one RGBA pixel (straight alpha). */
function over(buf, x, y, src, j) {
    const a = src[j + 3];
    if (x < 0 || y < 0 || x >= W || y >= H || !a) return;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) buf[i + k] = Math.round((src[j + k] * sa + buf[i + k] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}

function blit(buf, img, x0, y0, sx, sw, stride) {
    for (let yy = 0; yy < img.height; yy++) {
        for (let xx = 0; xx < sw; xx++) over(buf, x0 + xx, y0 + yy, img.px, (yy * stride + sx + xx) * 4);
    }
}

function textWidth(atlas, s) {
    let w = 0;
    for (const ch of s) w += (atlas.glyphs[ch] || [0, 0, 0])[2];
    return w;
}

/* s centred on cx, baseline at y. */
function drawText(buf, atlas, s, cx, y) {
    let x = Math.round(cx - textWidth(atlas, s) / 2);
    const top = y - atlas.baseline;
    for (const ch of s) {
        const g = atlas.glyphs[ch];
        if (!g) continue;
        blit(buf, atlas, x - atlas.pad, top, g[0], g[1], atlas.width);
        x += g[2];
    }
}

function drawLabel(buf, l, cx, y) {
    blit(buf, l, Math.round(cx - l.width / 2), y - l.baseline, 0, l.width, l.width);
}

function fmt(v) {
    if (typeof v !== 'number') return '--';
    if (v >= 99.95) return '99+';
    return v.toFixed(1).replace('.', ',');
}

/* state: { now: number|null, standing: bool, avg: number|null } */
function render(state) {
    const buf = Buffer.from(base);
    const cx = W / 2;
    drawText(buf, big, fmt(state.now), cx, gfx.pos.value);
    drawLabel(buf, state.standing ? labels.idle : labels.now, cx, gfx.pos.unit);
    drawText(buf, mid, '∅ ' + fmt(state.avg), cx, gfx.pos.avg);
    drawLabel(buf, labels.avg, cx, gfx.pos.avgLabel);
    return buf;
}

module.exports = { render: render, width: W, height: H };
