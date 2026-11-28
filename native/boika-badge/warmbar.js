// SPDX-License-Identifier: MIT
// Draws the warm-up bar into an RGBA buffer (straight alpha):
//   warming:  "OLEJ 34°C"  [=====------]   bar in M colours up to the threshold
//   ready:    "SILNIK GOTOWY ✓" (check mark in green), centred
//   dpf:      "WYPALANIE"  [=====------]   soot burnt so far (no bar: "WYPALANIE DPF")
//   done:     "DPF WYPALONY ✓";  cut:  "WYPALANIE PRZERWANE" in amber
//   eko:      "EKO 72%"  [=======---]  in green
//   text:     any short text, centred, white / 'amber' / 'green' (AKU 14,2 V, 14 KM · 7,80 ZŁ)
'use strict';

const zlib = require('zlib');
const font = require('./font.js');

const W = 326;
const H = 34;
const PAD = 2;               // each glyph has 2 px of outline room on both sides
const atlas = zlib.inflateSync(Buffer.from(font.data, 'base64'));
const M_COLOURS = [[0, 166, 230], [22, 58, 140], [226, 32, 44]];   // light blue, dark blue, red
const GREEN = [40, 210, 100];
const AMBER = [255, 176, 32];
const ECO_COLOURS = [[30, 150, 80], [90, 230, 130]];     // the eco bar, darker to lighter green

function over(buf, x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) / oa);
    buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) / oa);
    buf[i + 2] = Math.round((b * sa + buf[i + 2] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}

function textWidth(s) {
    let w = 0;
    for (const ch of s) {
        const g = font.glyphs[ch] || font.glyphs[' '];
        w += g[1] - 2 * PAD;
    }
    return w + 2 * PAD;
}

function drawText(buf, s, x0, y0, tintFor) {
    let x = x0;
    for (const ch of s) {
        const g = font.glyphs[ch] || font.glyphs[' '];
        const tint = tintFor ? tintFor(ch) : null;
        for (let yy = 0; yy < font.height; yy++) {
            for (let xx = 0; xx < g[1]; xx++) {
                const j = (yy * font.width + g[0] + xx) * 4;
                const a = atlas[j + 3];
                if (!a) continue;
                let r = atlas[j], gg = atlas[j + 1], b = atlas[j + 2];
                if (tint && r > 100) { r = tint[0]; gg = tint[1]; b = tint[2]; }
                over(buf, x + xx, y0 + yy, r, gg, b, a);
            }
        }
        x += g[1] - 2 * PAD;
    }
}

function mColour(t) {
    const s = Math.max(0, Math.min(1, t)) * (M_COLOURS.length - 1);
    const i = Math.min(M_COLOURS.length - 2, Math.floor(s));
    const f = s - i;
    return M_COLOURS[i].map(function (c, k) { return Math.round(c + (M_COLOURS[i + 1][k] - c) * f); });
}

function drawBar(buf, frac, colours) {
    const x0 = 172, x1 = W - 4, y0 = 12, y1 = 22;
    const fill = x0 + Math.round((x1 - x0) * Math.max(0, Math.min(1, frac)));
    for (let y = y0 - 1; y <= y1 + 1; y++) {
        for (let x = x0 - 1; x <= x1 + 1; x++) {
            const edge = y === y0 - 1 || y === y1 + 1 || x === x0 - 1 || x === x1 + 1;
            if (edge) { over(buf, x, y, 10, 10, 12, 200); continue; }
            if (x < fill) {
                const t = (x - x0) / (x1 - x0);
                const c = colours ? colours[0].map(function (v, k) { return Math.round(v + (colours[1][k] - v) * t); }) : mColour(t);
                const shine = y < y0 + 4 ? 40 : 0;
                over(buf, x, y, Math.min(255, c[0] + shine), Math.min(255, c[1] + shine), Math.min(255, c[2] + shine), 255);
            } else {
                over(buf, x, y, 62, 66, 76, 210);
            }
        }
    }
}

/* label: 'OLEJ' or 'PŁYN'; temp in degrees C or null; threshold in degrees C. */
function render(state) {
    const buf = Buffer.alloc(W * H * 4);
    const centred = function (s, tintFor) { drawText(buf, s, Math.round((W - textWidth(s)) / 2), 2, tintFor); };
    const greenCheck = function (ch) { return ch === '✓' ? GREEN : null; };
    if (state.ready) {
        centred('SILNIK GOTOWY ✓', greenCheck);
        return buf;
    }
    if (state.dpf === 'done') {
        centred('DPF WYPALONY ✓', greenCheck);
        return buf;
    }
    if (state.dpf === 'cut') {
        centred('WYPALANIE PRZERWANE', function () { return AMBER; });
        return buf;
    }
    if (typeof state.eko === 'number') {
        drawText(buf, 'EKO ' + Math.round(state.eko) + '%', 0, 2);
        drawBar(buf, state.eko / 100, ECO_COLOURS);
        return buf;
    }
    if (state.text) {
        const c = state.colour === 'amber' ? AMBER : state.colour === 'green' ? GREEN : null;
        centred(state.text, c ? function (ch) { return ch === '·' ? null : c; } : null);
        return buf;
    }
    if (state.dpf === 'regen') {
        if (typeof state.frac !== 'number') {
            centred('WYPALANIE DPF');
        } else {
            drawText(buf, 'WYPALANIE', 0, 2);
            drawBar(buf, state.frac);
        }
        return buf;
    }
    const t = typeof state.temp === 'number' ? String(Math.round(state.temp)) : '--';
    drawText(buf, (state.label || 'OLEJ') + ' ' + t + '°C', 0, 2);
    drawBar(buf, typeof state.temp === 'number' ? state.temp / state.threshold : 0);
    return buf;
}

module.exports = { render: render, width: W, height: H };
