'use strict';
// Renderer protocol and glyph drawing adapted from bmw-voice ipa-overlay.js 7e7a4e8. See NOTICE.
const fs = require('fs');
const net = require('net');
const path = require('path');
const zlib = require('zlib');

const DEFAULT_SOCKETS = [
    '/run/mgu-render/render.sock',
    '/run/mgu-renderd/renderd.sock',
];

// Universal mgu-render / idrive7-renderd message types (1..8 & 101..104)
const M = { HELLO: 1, PLACE: 2, SHOW: 3, ATLAS: 4, RAMP: 5, LAYER: 6, FRAME: 7, DROP_LAYER: 8 };
const E = { READY: 101, TICK: 102, ERROR: 103, STATS: 104 };

// Universal GLES2 draw ops (`gfx.c`)
const OP = {
    CLEAR: 1,
    RECT: 2,
    GRAD: 3,
    RRECT: 4,
    RSTROKE: 5,
    CARD: 6,
    ARC: 8,
    LINE: 9,
    GLYPHS: 11,
};
const OVERLAY_BOX={x:420,y:205,w:1080,h:310};
function packRgba(r, g, b, a) {
    const alpha = a === undefined ? 255 : Math.max(0, Math.min(255, Math.round(a * 255)));
    return (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | alpha) >>> 0;
}

function hexColor(hex, alpha) {
    const s = String(hex || '#0088ff').replace(/^#/, '');
    const n = parseInt(s.length === 3 ? (s[0] + s[0] + s[1] + s[1] + s[2] + s[2]) : s, 16) || 0;
    return packRgba((n >> 16) & 255, (n >> 8) & 255, n & 255, alpha === undefined ? 1 : alpha);
}

function cleanAtlasText(s) {
    return String(s || '')
        .replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u2014\u2013]/g, '-')
        .replace(/\u2022/g, '*');
}

function frameMsg(type, payload) {
    const len = payload ? payload.length : 0;
    const pad = (4 - (len & 3)) & 3;
    const out = Buffer.allocUnsafe(8 + len + pad);
    out.writeUInt32LE(type >>> 0, 0);
    out.writeUInt32LE((len + pad) >>> 0, 4);
    if (len) payload.copy(out, 8);
    if (pad) out.fill(0, 8 + len);
    return out;
}

function u32Msg(type, arr) {
    const u = new Uint32Array(arr);
    return frameMsg(type, Buffer.from(u.buffer, u.byteOffset, u.byteLength));
}

function computeAtlasId(familyName, size, cacheKey) {
    let id = 0;
    const k = familyName + '@' + size + (cacheKey ? ('#' + cacheKey) : '');
    for (let i = 0; i < k.length; i++) {
        id = (Math.imul(id, 31) + k.charCodeAt(i)) >>> 0;
    }
    return (id | 1) >>> 0;
}

class FontBank {
    constructor(fontDirs) {
        this.dirs = fontDirs || [];
        this.families = Object.create(null);
    }

    setDirs(dirs) {
        this.dirs = dirs || [];
    }

    loadFamily(name) {
        if (this.families[name] !== undefined) return this.families[name];
        for (let i = 0; i < this.dirs.length; i++) {
            const p = path.join(this.dirs[i], name + '.json');
            if (!fs.existsSync(p)) continue;
            try {
                const j = JSON.parse(fs.readFileSync(p, 'utf8'));
                const fam = (j.sizes || []).map((s) => ({
                    family: name,
                    cacheKey: j.cacheKey || '',
                    size: s.size,
                    ascent: s.ascent,
                    descent: s.descent,
                    atlasW: s.atlasW,
                    atlasH: s.atlasH,
                    glyphs: s.glyphs,
                    _alphaB64: s.alpha,
                    alpha: null,
                    atlasId: computeAtlasId(name, s.size, j.cacheKey || ''),
                }));
                this.families[name] = fam;
                return fam;
            } catch (e) {}
        }
        this.families[name] = null;
        return null;
    }

    getFont(bold, wantedSize) {
        const fam = this.loadFamily('inter-pl');
        if (!fam || !fam.length) return null;
        let best = null;
        for (let i = 0; i < fam.length; i++) {
            const f = fam[i];
            if (f.size >= wantedSize && (!best || f.size < best.size)) best = f;
        }
        if (!best) best = fam[fam.length - 1];
        if (!best.alpha) {
            best.alpha = zlib.inflateSync(Buffer.from(best._alphaB64, 'base64'));
        }
        return best;
    }

    measure(font, text, scale) {
        let w = 0;
        const s = String(text || '');
        for (const ch of s) {
            const cp = ch.codePointAt(0);
            const g = font.glyphs[cp] || font.glyphs[63];
            if (g) w += g[6] * scale;
        }
        return w;
    }
}

class DrawList {
    constructor() {
        this.buf = new ArrayBuffer(32768);
        this.u = new Uint32Array(this.buf);
        this.f = new Float32Array(this.buf);
        this.n = 0;
        this.atlases = [];
    }

    reset() {
        this.n = 0;
        this.atlases.length = 0;
    }

    _grow(k) {
        if (this.n + k <= this.u.length) return;
        let next = this.u.length * 2;
        while (next < this.n + k) next *= 2;
        const nb = new ArrayBuffer(next * 4);
        new Uint32Array(nb).set(this.u.subarray(0, this.n));
        this.buf = nb;
        this.u = new Uint32Array(nb);
        this.f = new Float32Array(nb);
    }

    clear(col) {
        this._grow(2);
        this.u[this.n++] = OP.CLEAR;
        this.u[this.n++] = col >>> 0;
    }

    rect(x, y, w, h, col) {
        if (!(w > 0 && h > 0)) return;
        this._grow(6);
        let i = this.n;
        this.u[i++] = OP.RECT;
        this.f[i++] = x; this.f[i++] = y; this.f[i++] = w; this.f[i++] = h;
        this.u[i++] = col >>> 0;
        this.n = i;
    }

    rrect(x, y, w, h, r, col) {
        if (!(w > 0 && h > 0)) return;
        this._grow(7);
        let i = this.n;
        this.u[i++] = OP.RRECT;
        this.f[i++] = x; this.f[i++] = y; this.f[i++] = w; this.f[i++] = h; this.f[i++] = r;
        this.u[i++] = col >>> 0;
        this.n = i;
    }

    fitText(fontBank, str, size, bold, maxWidth) {
        const s = cleanAtlasText(str);
        if (!s) return '';
        const font = fontBank.getFont(bold, size);
        if (!font) return s;
        const sc = size / font.size;
        if (fontBank.measure(font, s, sc) <= maxWidth) return s;
        let cut = s;
        while (cut.length > 1 && fontBank.measure(font, cut + '…', sc) > maxWidth) {
            cut = cut.slice(0, -1);
        }
        return cut + '…';
    }

    text(fontBank, str, x, y, size, col, opts) {
        const s = cleanAtlasText(str);
        if (!s) return 0;
        const o = opts || {};
        const font = fontBank.getFont(!!o.bold, size);
        if (!font) return 0;
        const sc = size / font.size;
        const sp = o.spacing || 0;
        const totalW = fontBank.measure(font, s, sc) + sp * Math.max(0, s.length - 1);
        let pen = o.align === 'center' ? (x - totalW / 2) : (o.align === 'right' ? (x - totalW) : x);

        const head = this.n;
        this._grow(4 + s.length * 8);
        let i = head + 4;
        let cnt = 0;
        for (const ch of s) {
            const cp = ch.codePointAt(0);
            const g = font.glyphs[cp] || font.glyphs[63];
            if (!g) continue;
            const gx = g[0], gy = g[1], gw = g[2], gh = g[3];
            if (gw && gh) {
                this.f[i++] = pen + g[4] * sc;
                this.f[i++] = y + g[5] * sc;
                this.f[i++] = gw * sc;
                this.f[i++] = gh * sc;
                this.f[i++] = gx;
                this.f[i++] = gy;
                this.f[i++] = gx + gw;
                this.f[i++] = gy + gh;
                cnt++;
            }
            pen += g[6] * sc + sp;
        }
        if (cnt > 0) {
            this.u[head] = OP.GLYPHS;
            this.u[head + 1] = font.atlasId;
            this.u[head + 2] = col >>> 0;
            this.u[head + 3] = cnt;
            this.n = i;
            if (this.atlases.indexOf(font) < 0) this.atlases.push(font);
        }
        return totalW;
    }

    bytes() {
        const sub = this.u.subarray(0, this.n);
        return Buffer.from(sub.buffer, sub.byteOffset, sub.byteLength);
    }
}

class IpaOverlay {
    constructor(opts) {
        const o = opts || {};
        this.sockets = o.sockets || (process.env.BV_RENDER_SOCKET ? [process.env.BV_RENDER_SOCKET] : DEFAULT_SOCKETS);
        this.box = o.box || OVERLAY_BOX;
        this.onLog = o.onLog || (() => {});
        this.fontBank = new FontBank(this._buildFontDirs(o.extraFontDirs));
        this.drawList = new DrawList();

        this.sock = null;
        this.sockIdx = 0;
        this.connected = false;
        this.ready = false;
        this.placed = false;
        this.visible = false;
        this.closed = false;
        this.inbuf = Buffer.alloc(0);
        this.sentAtlases = new Set();

        this.phase = 'hidden'; // hidden | listening | thinking | result
        this.modeTag = 'ptt';  // ptt | hey_bmw
        this.speakerZone = 'driver';
        this.headline = '';
        this.subline = '';
        this.ok = true;
        this.micDb = -55;
        this.tick = 0;

        this.animTimer = null;
        this.hideTimer = null;
        this.retryTimer = null;
        this.reassertTimers = [];
    }

    _buildFontDirs(extra) {
        const list = [];
        if (process.env.BV_FONTS_DIR) list.push(process.env.BV_FONTS_DIR);
        if (Array.isArray(extra)) extra.forEach((d) => { if (d) list.push(d); });
        list.push(path.join(__dirname, 'fonts'));
        list.push(path.join(__dirname, '..', '..', 'kit', 'localization', 'fonts'));
        list.push(path.join(__dirname, '..', '..', 'kit', 'runtime', 'fonts'));
        return list;
    }
    start() {
        this.closed = false;
        this._connectNext(0);
    }

    stop() {
        this.closed = true;
        this._clearTimers();
        if (this.retryTimer) {
            clearTimeout(this.retryTimer);
            this.retryTimer = null;
        }
        if (this.sock) {
            try {
                if (this.connected && this.ready) {
                    this.sock.write(u32Msg(M.SHOW, [0]));
                }
                this.sock.destroy();
            } catch (e) {}
            this.sock = null;
        }
        this.connected = false;
        this.ready = false;
        this.placed = false;
        this.visible = false;
    }

    _connectNext(idx) {
        if (this.closed || this.sock) return;
        const available = this.sockets.filter((p) => {
            try { return fs.statSync(p).isSocket(); } catch (e) { return false; }
        });
        if (!available.length) {
            this._scheduleRetry(4000);
            return;
        }
        const target = available[idx % available.length];
        let triedFallback = false;
        const s = net.createConnection(target);
        this.sock = s;

        s.on('connect', () => {
            this.connected = true;
            this.ready = false;
            this.placed = false;
            this.inbuf = Buffer.alloc(0);
            this.sentAtlases.clear();
            if (s.setNoDelay) s.setNoDelay(true);
            this._write(frameMsg(M.HELLO, Buffer.from('bimmer_voice_pl', 'utf8')));
        });

        s.on('data', chunk=>{try{this._onData(chunk);}catch(e){s.destroy();}});

        s.on('error', () => {
            if (!this.connected && idx + 1 < available.length) {
                triedFallback = true;
            }
        });

        s.on('close', () => {
            if (this.sock === s) this.sock = null;
            this.connected = false;
            this.ready = false;
            this.placed = false;
            if (this.closed) return;
            if (triedFallback) {
                this._connectNext(idx + 1);
            } else {
                this._scheduleRetry(3500);
            }
        });
    }

    _scheduleRetry(ms) {
        if (this.closed || this.retryTimer) return;
        this.retryTimer = setTimeout(() => {
            this.retryTimer = null;
            if (!this.closed) {
                this.sockIdx = (this.sockIdx + 1) & 1023;
                this._connectNext(this.sockIdx);
            }
        }, ms);
        if (this.retryTimer.unref) this.retryTimer.unref();
    }

    _write(buf) {
        if (!this.sock || !this.connected) return false;
        try { return this.sock.write(buf); } catch (e) { return false; }
    }

    _onData(chunk) {
        this.inbuf = this.inbuf.length ? Buffer.concat([this.inbuf, chunk]) : chunk;
        while (this.inbuf.length >= 8) {
            const type = this.inbuf.readUInt32LE(0);
            const len = this.inbuf.readUInt32LE(4);
            if (this.inbuf.length < 8 + len) break;
            const payload = this.inbuf.slice(8, 8 + len);
            this.inbuf = this.inbuf.slice(8 + len);

            if (type === E.READY) {
                this.ready = true;
                this._sendPlace();
                
                if (this.phase !== 'hidden') {
                    this._renderAndSend(true);
                }
            } else if (type === E.ERROR) {
                this.onLog('ipa-overlay renderer warn: ' + payload.toString('utf8'));
            }
        }
    }
    _sendPlace(overrideW) {
        if (!this.ready) return;
        const useW = overrideW || this.box.w;
        const b = Buffer.alloc(28);
        b.writeInt32LE(this.box.x | 0, 0);
        b.writeInt32LE(this.box.y | 0, 4);
        b.writeInt32LE(useW | 0, 8);
        b.writeInt32LE(this.box.h | 0, 12);
        b.writeFloatLE(1.0, 16);
        b.writeFloatLE(0.0, 20);
        b.writeFloatLE(0.0, 24);
        this.sentAtlases.clear();
        this._write(frameMsg(M.PLACE, b));
        this.placed = true;
    }

    _ensureAtlases(fontsUsed) {
        for (let i = 0; i < fontsUsed.length; i++) {
            const f = fontsUsed[i];
            if (this.sentAtlases.has(f.atlasId) || !f.alpha) continue;
            const head = Buffer.alloc(12);
            head.writeUInt32LE(f.atlasId >>> 0, 0);
            head.writeUInt32LE(f.atlasW >>> 0, 4);
            head.writeUInt32LE(f.atlasH >>> 0, 8);
            this._write(frameMsg(M.ATLAS, Buffer.concat([head, f.alpha])));
            this.sentAtlases.add(f.atlasId);
        }
    }

    _clearTimers() {
        if (this.animTimer) {
            clearInterval(this.animTimer);
            this.animTimer = null;
        }
        if (this.hideTimer) {
            clearTimeout(this.hideTimer);
            this.hideTimer = null;
        }
        while (this.reassertTimers.length) {
            clearTimeout(this.reassertTimers.pop());
        }
    }

    _scheduleTopReassertions() {
        while (this.reassertTimers.length) clearTimeout(this.reassertTimers.pop());
        [120, 680, 2200, 4200, 5800, 8200, 11000, 13500].forEach((delayMs) => {
            const t = setTimeout(() => {
                if (this.phase === 'hidden' || !this.ready || !this.placed) return;
                this._write(u32Msg(M.SHOW, [1]));
                this.visible = true;
            }, delayMs);
            if (t.unref) t.unref();
            this.reassertTimers.push(t);
        });
    }

    hide() {
        this._clearTimers();
        this.phase = 'hidden';
        this.headline=this.subline='';
        if (this.visible && this.ready) {
            this._write(u32Msg(M.SHOW, [0]));
        }
        this.visible = false;
    }


    present(phase,heard,reply) {
        this._clearTimers();
        this.phase=phase;
        this.headline=heard || '';
        this.subline=reply || '';
        if(this.ready)this._renderAndSend(true);
        this._scheduleTopReassertions();
        this.hideTimer=setTimeout(()=>this.hide(),phase==='result'||phase==='error'?6000:30000);
        this.hideTimer.unref();
    }

    _drawScene(){
        const d=this.drawList, bank=this.fontBank;
        d.reset(); d.clear(0);
        const accent=hexColor(this.phase==='error'?'#ffb367':this.phase==='result'?'#64edc1':'#66ceff');
        d.rrect(4,4,1072,302,26,hexColor('#08121f',0.99));
        d.rrect(40,38,64,64,18,hexColor('#173751'));
        [16,30,42,26,14].forEach((h,i)=>d.rrect(52+i*9,70-h/2,5,h,2.5,accent));
        const text=(line,x,y,size,color,width)=>d.text(bank,d.fitText(bank,line,size,false,width),x,y,size,color);
        text('BIMMER VOICE PL',127,79,26,accent,430);
        text(({start:'Przygotowanie',listen:'Słucham',think:'Rozpoznawanie',wait:'Sprawdzam',result:'Wynik',error:'Uwaga'})[this.phase],768,79,25,accent,280);
        d.rect(42,123,996,1,hexColor('#35485b'));
        text(this.headline?'Ty: '+this.headline:'',44,182,32,hexColor('#acc5de'),992);
        text(this.subline,44,this.headline?257:222,40,hexColor('#ffffff'),992);
    }
    _renderAndSend(forceShow) {
        this._drawScene();
        if (!this.ready || !this.placed) return false;
        this._ensureAtlases(this.drawList.atlases);
        this._write(frameMsg(M.FRAME, this.drawList.bytes()));
        if (forceShow || !this.visible) {
            this._write(u32Msg(M.SHOW, [1]));
            this.visible = true;
        }
        return true;
    }
}
module.exports={IpaOverlay};
