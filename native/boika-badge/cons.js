// SPDX-License-Identifier: MIT
// Draws the consumption panel into an RGBA buffer (straight alpha), in the place
// of the cluster's own consumption widget, which the cluster hides while the
// badge is on the panel. No box, like the cluster's own figures:
//
//          18,0
//        l/100 km            (l/h when standing)
//        ▬▬▬▬▬▬▬▬            M stripes
//         ∅ 7,4              trip computer's average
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

// The live figure's colour: green below the average, red on a heavy foot.
const GREEN = [90, 225, 130];
const RED = [255, 92, 80];

/* Source-over of one RGBA pixel (straight alpha); tint (optional) colours the
 * white glyph and leaves its dark outline as it is. */
function over(cv, x, y, src, j, tint) {
    const a = src[j + 3];
    y -= cv.y0;                           // the canvas is rows y0 .. y0 + h of the panel
    if (x < 0 || y < 0 || x >= W || y >= cv.h || !a) return;
    const buf = cv.buf;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    for (let k = 0; k < 3; k++) {
        const c = tint ? src[j + k] * tint[k] / 255 : src[j + k];
        buf[i + k] = Math.round((c * sa + buf[i + k] * da * (1 - sa)) / oa);
    }
    buf[i + 3] = Math.round(oa * 255);
}

function blit(cv, img, x0, y0, sx, sw, stride, tint) {
    for (let yy = 0; yy < img.height; yy++) {
        const y = y0 + yy - cv.y0;
        if (y < 0 || y >= cv.h) continue;
        for (let xx = 0; xx < sw; xx++) over(cv, x0 + xx, y0 + yy, img.px, (yy * stride + sx + xx) * 4, tint);
    }
}

/* green: clearly under the average; red: twice the average and over 12 l/100 km. */
function tone(state) {
    if (state.standing || typeof state.now !== 'number' || typeof state.avg !== 'number') return null;
    if (state.now < state.avg * 0.9) return 'green';
    if (state.now > state.avg * 2 && state.now > 12) return 'red';
    return null;
}

function textWidth(atlas, s) {
    let w = 0;
    for (const ch of s) w += (atlas.glyphs[ch] || [0, 0, 0])[2];
    return w;
}

/* s centred on cx, baseline at y. */
function drawText(buf, atlas, s, cx, y, tint) {
    let x = Math.round(cx - textWidth(atlas, s) / 2);
    const top = y - atlas.baseline;
    for (const ch of s) {
        const g = atlas.glyphs[ch];
        if (!g) continue;
        blit(buf, atlas, x - atlas.pad, top, g[0], g[1], atlas.width, tint);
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

// The panel is drawn as two layers, so the live figure (which changes all the
// time) is sent to the cluster without the average (which seldom does).
const SPLIT = 110;                        // live: rows 0 .. SPLIT, average: SPLIT .. H

function canvas(y0, h) {
    return { buf: Buffer.from(base.slice(y0 * W * 4, (y0 + h) * W * 4)), y0: y0, h: h };
}

/* The live figure and its unit: W x SPLIT. state: { now, standing, avg, plain (white, no colour) } */
function renderLive(state) {
    const cv = canvas(0, SPLIT);
    const t = state.plain ? null : tone(state);
    drawText(cv, big, fmt(state.now), W / 2, gfx.pos.value, t === 'green' ? GREEN : t === 'red' ? RED : null);
    drawLabel(cv, state.standing ? labels.idle : labels.now, W / 2, gfx.pos.unit);
    return cv.buf;
}

/* Only the unit under the live figure (l/100 km, l/h): W x SPLIT, for when the
 * figure itself is a text layer drawn by the cluster. */
function renderLiveLabel(standing) {
    const cv = canvas(0, SPLIT);
    drawLabel(cv, standing ? labels.idle : labels.now, W / 2, gfx.pos.unit);
    return cv.buf;
}

/* The fonts for the live figure as cluster text layers: { w, h, px (r8), line, glyphs } */
const textFont = Object.assign({ px: unpack(gfx.textFont.data) }, gfx.textFont);
const textShadow = Object.assign({ px: unpack(gfx.textShadow.data) }, gfx.textShadow);
// where the text layers go in the panel: their line's top, so the baseline is where the image's is
const TEXT_TOP = gfx.pos.value - 64;
const TEXT_H = gfx.textFont.line;

/* The M stripes and the average: W x (H - SPLIT). */
function renderAvg(avg) {
    const cv = canvas(SPLIT, H - SPLIT);
    drawText(cv, mid, '∅ ' + fmt(avg), W / 2, gfx.pos.avg);
    return cv.buf;
}

/* The whole panel (previews and tests). */
function render(state) {
    return Buffer.concat([renderLive(state), renderAvg(state.avg)]);
}

module.exports = {
    render: render, renderLive: renderLive, renderLiveLabel: renderLiveLabel, renderAvg: renderAvg, tone: tone, fmt: fmt,
    textFont: textFont, textShadow: textShadow, textTop: TEXT_TOP, textH: TEXT_H, GREEN: GREEN, RED: RED,
    width: W, height: H, split: SPLIT
};
