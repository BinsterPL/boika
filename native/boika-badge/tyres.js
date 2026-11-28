// SPDX-License-Identifier: MIT
// Tyre pressures: the panel under the badge (a car from above, each tyre's
// pressure by its wheel, a low one amber with "!") and what is low.
//
// From de.bmw.infotainment.vehicle.TPMS: statusTyrePressure
// (actualValuePressureTyreFLH / FRH / RLH / RRH) and statusTargetTyrePressure
// (targetPressureTyre...), 0.1 bar a step, 65532 and up = none. Field names and
// scaling follow apps/live_data in cauliflowermossgrape/idrive7-apps (MIT,
// Copyright (c) 2026 cauliflowermossgrape).
'use strict';

const zlib = require('zlib');
const font = require('./font.js');
const gfx = require('./tyregfx.js');

const W = gfx.width;
const H = gfx.height;
const PAD = 2;
const WHITE = [236, 240, 246];
const AMBER = [255, 176, 32];
const CORNERS = ['FLH', 'FRH', 'RLH', 'RRH'];      // front left, front right, rear left, rear right
const LOW_BY = 0.2;            // bar under the car's own target
const atlas = zlib.inflateSync(Buffer.from(font.data, 'base64'));
const base = zlib.inflateSync(Buffer.from(gfx.base, 'base64'));

function bar(raw) {
    return typeof raw === 'number' && raw > 0 && raw < 65532 && raw / 10 >= 0.5 && raw / 10 <= 6 ? raw / 10 : null;
}

/* [FL, FR, RL, RR] in bar from statusTyrePressure / statusTargetTyrePressure. */
function pressures(v) {
    return CORNERS.map(function (c) { return bar(v && v['actualValuePressureTyre' + c]); });
}
function targets(v) {
    return CORNERS.map(function (c) { return bar(v && v['targetPressureTyre' + c]); });
}

/* The low tyres' indexes: under the car's target by LOW_BY, or, without a
 * target, LOW_BY + 0.1 under the highest of the other three. */
function low(p, t) {
    const out = [];
    p.forEach(function (v, i) {
        if (v === null) return;
        if (t && t[i] !== null) {
            if (v <= t[i] - LOW_BY + 1e-9) out.push(i);
            return;
        }
        const others = p.filter(function (o, j) { return j !== i && o !== null; });
        if (others.length && v <= Math.max.apply(null, others) - LOW_BY - 0.1 + 1e-9) out.push(i);
    });
    return out;
}

function over(buf, x, y, r, g, b, a) {
    if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
    const i = (y * W + x) * 4;
    const da = buf[i + 3] / 255;
    const sa = a / 255;
    const oa = sa + da * (1 - sa);
    buf[i] = Math.round((r * sa + buf[i] * da * (1 - sa)) / oa);
    buf[i + 1] = Math.round((g * sa + buf[i + 1] * da * (1 - sa)) / oa);
    buf[i + 2] = Math.round((b * sa + buf[i + 2] * da * (1 - sa)) / oa);
    buf[i + 3] = Math.round(oa * 255);
}

function textWidth(s) {
    let w = 0;
    for (const ch of s) w += (font.glyphs[ch] || font.glyphs[' '])[1] - 2 * PAD;
    return w + 2 * PAD;
}

/* s centred on (cx, cy), tinted (the glyphs' light pixels) when tint is given. */
function drawText(buf, s, cx, cy, tint) {
    let x = Math.round(cx - textWidth(s) / 2);
    const y0 = Math.round(cy - font.height / 2) + 1;
    for (const ch of s) {
        const g = font.glyphs[ch] || font.glyphs[' '];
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

/* p: [FL, FR, RL, RR] in bar (null: none); lows: indexes to show amber. */
function render(p, lows) {
    const buf = Buffer.from(base);
    const ws = gfx.wheelSize;
    p.forEach(function (v, i) {
        const isLow = lows.indexOf(i) >= 0;
        const c = isLow ? AMBER : WHITE;
        const w = gfx.wheels[i];
        for (let y = w[1]; y < w[1] + ws[1]; y++) {
            for (let x = w[0]; x < w[0] + ws[0]; x++) over(buf, x, y, c[0], c[1], c[2], 255);
        }
        const s = v === null ? '--' : v.toFixed(1).replace('.', ',');
        drawText(buf, (isLow ? '! ' : '') + s, gfx.labels[i][0], gfx.labels[i][1], isLow ? AMBER : null);
    });
    return buf;
}

module.exports = { render: render, pressures: pressures, targets: targets, low: low, width: W, height: H, CORNERS: CORNERS };
