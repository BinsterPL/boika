// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 BinsterPL
/**
 * control - the app's client of the badge service's control socket
 * (/dev/shm/boika-badge/ctl.sock). One JSON object per line, reconnecting
 * every second while the page is open; the service keeps running when the
 * app closes it.
 *
 *   app   -> badge   {"cmd":"status"} | {"cmd":"mode","mode":"always"|"start"|"off"}
 *                    | {"cmd":"preview"} | {"cmd":"warmup","on":true|false}
 *                    | {"cmd":"dpf","on":true|false} | {"cmd":"consumption","value":"trip1"|"trip2"|"off"}
 *                    | {"cmd":"price","delta":0.05}
 *   badge -> app     {"ev":"status","mode":...,"shown":true|false,"startSeconds":N,
 *                     "warmup":true|false,"warmPhase":...,"oil":N|null,"coolant":N|null,
 *                     "panel":{...},"dpf":{on,status,index,temp,soot,regens,sinceKm,avgKm,
 *                     regen,frac,phase,last}}
 *
 * The reconnecting socket follows LineSocket in Brusk-eng/carplay-map-cluster
 * (app/carplay_map_toggle/src/control.js, GPL-3.0-or-later).
 */
'use strict';

const EventEmitter = require('events');
const net = require('net');

const CTL_PATH = '/dev/shm/boika-badge/ctl.sock';
const RETRY_MS = 1000;

const MODE_LABELS = {
    always: 'Zawsze widoczny',
    start: 'Tylko po starcie',
    off: 'Wyłączony'
};

/* cluster-render's panel slot states (PROTOCOL.md "Target states") that mean
 * the cluster is not showing the badge right now. */
const PANEL_LABELS = {
    acquiring: 'zegary: łączenie',
    parked: 'zegary: zajęte (ostrzeżenie lub inny ekran)',
    waiting: 'zegary: czekam na miejsce',
    unavailable: 'zegary: niedostępne',
    loading: 'zegary: ładowanie',
    loaded: 'zegary: ładowanie'
};

/* 12.3 -> "12,3" */
function dec(n, digits) {
    return n.toFixed(digits).replace('.', ',');
}

/* The DPF line of the page. */
function dpfLine(d) {
    if (!d) {
        return 'DPF: …';
    }
    if (d.on === false) {
        return 'DPF: wskaźnik wyłączony';
    }
    switch (d.status) {
    case 'no-link':
        return 'DPF: brak dostępu do diagnostyki';
    case 'no-answer':
        return 'DPF: sterownik silnika nie odpowiada (zapłon wyłączony?)';
    case 'not-diesel':
        return `DPF: nieobsługiwany sterownik silnika (${d.index || '?'})`;
    case 'ok':
        break;
    default:
        return 'DPF: łączenie ze sterownikiem silnika…';
    }
    const soot = typeof d.soot === 'number' ? `sadza ${dec(d.soot, 1)} g` : 'sadza --';
    if (d.regen) {
        const pct = typeof d.frac === 'number' ? ` · ${Math.round(d.frac * 100)}%` : '';
        return `DPF: WYPALANIE · ${soot}${pct} · nie gaś silnika`;
    }
    let text = `DPF: ${soot}`;
    if (typeof d.sinceKm === 'number') {
        text += ` · ${Math.round(d.sinceKm)} km od wypalenia`;
        if (typeof d.avgKm === 'number' && d.avgKm > 0) {
            text += ` (zwykle co ${d.avgKm})`;
        }
    }
    if (d.last && d.last.result === 'interrupted' && Date.now() - d.last.at < 2 * 3600 * 1000) {
        text += ' · ostatnie przerwane';
    }
    return text;
}

class BadgeControl extends EventEmitter {
    /* options: ctlPath, retryMs, log ({info, warn}). Emits 'change'. */
    constructor(options) {
        super();
        const o = options || {};
        this.path = o.ctlPath || CTL_PATH;
        this.retryMs = o.retryMs || RETRY_MS;
        this._log = o.log || { info() {}, warn() {} };
        this.status = null;
        this.link = 'down';
        this._open = false;
        this._socket = null;
        this._buf = '';
        this._timer = null;
    }

    open() {
        if (!this._open) {
            this._open = true;
            this._connect();
        }
    }

    close() {
        this._open = false;
        clearTimeout(this._timer);
        this._timer = null;
        if (this._socket) {
            this._socket.end();
            this._socket = null;
        }
        this.link = 'down';
        this.status = null;
        this.emit('change');
    }

    connected() {
        return this.link === 'up';
    }

    setMode(mode) {
        this._send({ cmd: 'mode', mode: mode });
    }

    preview() {
        this._send({ cmd: 'preview' });
    }

    /* Flips the warm-up bar on or off. */
    toggleWarmup() {
        this._send({ cmd: 'warmup', on: !this.warmupOn() });
    }

    /* Flips the DPF indicator on or off. */
    toggleDpf() {
        const d = this.status && this.status.dpf;
        this._send({ cmd: 'dpf', on: !(d && d.on !== false) });
    }

    /* Average consumption on the cluster: trip 1 -> trip 2 -> off -> trip 1. */
    nextConsumption() {
        const c = this.status && this.status.consumption;
        const order = ['trip1', 'trip2', 'off'];
        const next = order[(order.indexOf((c && c.mode) || 'trip1') + 1) % order.length];
        this._send({ cmd: 'consumption', value: next });
    }

    /* The live figure: image -> text -> off -> image (the service restarts for it). */
    nextLive() {
        const order = ['image', 'text', 'off'];
        const cur = (this.status && this.status.live) || 'image';
        this._send({ cmd: 'live', value: order[(order.indexOf(cur) + 1) % order.length] });
    }

    /* Everything read from the car beyond the oil on or off (the service restarts for it). */
    toggleCarReads() {
        const on = !(this.status && this.status.carReads === false);
        this._send({ cmd: 'carReads', on: !on });
    }

    /* Live consumption read every 2 s -> 1 s -> 0.5 s -> 2 s. */
    nextConsRate() {
        const c = this.status && this.status.consumption;
        const order = [2000, 1000, 500];
        const next = order[(order.indexOf((c && c.readMs) || 2000) + 1) % order.length];
        this._send({ cmd: 'consRate', ms: next });
    }

    changePrice(delta) {
        this._send({ cmd: 'price', delta: delta });
    }

    /* The trip going on, or the last one. */
    tripText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const t = this.connected() && this.status && this.status.trips;
        if (!t) {
            return '';
        }
        const line = (r) => `${dec(r.km, 1)} km · ${dec(r.l, 2)} l · ${dec(r.cost, 2)} zł` +
            (r.km > 0.5 ? ` (${dec(r.l / r.km * 100, 1)} l/100)` : '');
        const eco = (e) => (typeof e === 'number' ? ` · eko ${e}%` : '');
        if (t.current && t.current.km >= 0.3) {
            return `Ta trasa: ${line(t.current)}${eco(t.currentEco)}`;
        }
        return t.last ? `Ostatnia trasa: ${line(t.last)}${eco(t.lastEco)}` : 'Trasy: jeszcze żadnej';
    }

    totalsText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const t = this.connected() && this.status && this.status.trips;
        if (!t || !t.totals) {
            return '';
        }
        const z = (r) => `${dec(r.cost, 2)} zł`;
        return `Dziś ${z(t.totals.today)} · 7 dni ${z(t.totals.week)} · 30 dni ${z(t.totals.month)}`;
    }

    /* "Eko: tydzień 65% · rekord 88%" */
    ecoText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const t = this.connected() && this.status && this.status.trips;
        if (!t || !t.eco) {
            return '';
        }
        const pct = (v) => (typeof v === 'number' ? `${v}%` : '--');
        return `Eko: tydzień ${pct(t.eco.week)} · rekord ${pct(t.eco.best)}`;
    }

    /* "Bak: ~11 l · do pełna ~31 l ≈ 219 zł" */
    tankText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const s = this.connected() && this.status;
        const k = s && s.tank;
        if (!k) {
            return '';
        }
        if (typeof k.level !== 'number') {
            return 'Bak: brak odczytu';
        }
        const free = Math.max(0, k.size - k.level);
        const price = s.trips ? s.trips.price : 0;
        return `Bak: ~${Math.round(k.level)} l · do pełna ~${Math.round(free)} l ≈ ${Math.round(free * price)} zł`;
    }

    /* How the engine unit's fuel figure is corrected to the car's own (learned from the trip computer). */
    calText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const c = this.connected() && this.status && this.status.consumption;
        if (!c || typeof c.k !== 'number') {
            return '';
        }
        if (!c.kN) {
            return 'Kalibracja spalania: uczy się (po ok. 15 km jazdy)';
        }
        return `Kalibracja spalania: ×${dec(c.k, 2)} (z ${c.kN} odcinków po 15 km)`;
    }

    /* "Opony: 2,3 · 2,3 · 2,4 · 2,4 bar (P przód za niskie)" - front left, front right, rear left, rear right. */
    tyresText() {
        if (this.status && this.status.full === false) {
            return '';               // the light version reads none of it
        }
        const t = this.connected() && this.status && this.status.tyres;
        if (!t) {
            return '';
        }
        if (!t.p || t.p.every((v) => v === null)) {
            return 'Opony: brak odczytu (czujniki budzą się w czasie jazdy)';
        }
        const names = ['lewe przód', 'prawe przód', 'lewe tył', 'prawe tył'];
        const v = t.p.map((x) => (typeof x === 'number' ? dec(x, 1) : '--')).join(' · ');
        const low = (t.low || []).map((i) => names[i]);
        return `Opony: ${v} bar` + (low.length ? ` · za niskie: ${low.join(', ')}` : '');
    }

    /* The last three regenerations: "Wypalenia: 26.11 ✓ po 482 km · 14.11 ✗ przerwane" */
    dpfHistoryText() {
        const h = this.connected() && this.status && this.status.dpfHistory;
        if (!h) {
            return '';
        }
        if (!h.length) {
            return 'Wypalenia: jeszcze żadnego';
        }
        const day = (ms) => { const d = new Date(ms); return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')}`; };
        return 'Wypalenia: ' + h.map((e) => e.result === 'done'
            ? `${day(e.at)} ✓${typeof e.km === 'number' ? ` po ${e.km} km` : ''}`
            : `${day(e.at)} ✗ przerwane`).join(' · ');
    }

    dpfText() {
        return this.connected() && this.status ? dpfLine(this.status.dpf) : '';
    }

    warmupOn() {
        return !!(this.status && this.status.warmup);
    }

    mode() {
        return this.status ? this.status.mode : null;
    }

    statusText() {
        if (!this.connected()) {
            return this.link === 'down' ? 'Łączenie…' : 'Usługa BOIKA nie działa';
        }
        const s = this.status;
        if (!s) {
            return 'Łączenie…';
        }
        const label = MODE_LABELS[s.mode] || s.mode;
        const extra = s.mode === 'start' ? ` (${s.startSeconds} s)` : '';
        let temp = '';
        if (typeof s.oil === 'number') {
            temp = ` · olej ${Math.round(s.oil)}°C`;
        } else if (typeof s.coolant === 'number') {
            temp = ` · płyn ${Math.round(s.coolant)}°C`;
        }
        const aku = typeof s.battery === 'number' ? ` · aku ${dec(s.battery, 1)} V` : '';
        const c = s.consumption;
        const from = { auto: '', trasa: ' (z trasy)', ostatnia: ' (z ost. trasy)' };
        const avg = c && c.mode !== 'off' ? (typeof c.avg === 'number' ? ` · śr. ${dec(c.avg, 1)}${from[c.avgFrom] || ''}` : ' · śr. brak') : '';
        const wanted = s.shown || s.warmPhase === 'warming' || s.warmPhase === 'ready';
        const p = s.panel && PANEL_LABELS[s.panel.state];
        const cluster = wanted && p ? ` · ${p}` : '';
        return `Tryb: ${label}${extra}${s.shown ? ' · widoczny' : ''}${temp}${aku}${avg}${cluster}`;
    }

    _send(obj) {
        if (this._socket && this.link === 'up') {
            this._socket.write(JSON.stringify(obj) + '\n');
        }
    }

    _connect() {
        if (!this._open || this._socket) {
            return;
        }
        const socket = net.connect(this.path);
        this._socket = socket;
        this._buf = '';
        socket.setEncoding('utf8');
        socket.on('connect', () => {
            if (this._socket !== socket) {
                return;
            }
            this._log.info(`connected to ${this.path}`);
            this.link = 'up';
            this.status = null;
            this.emit('change');
        });
        socket.on('data', (chunk) => {
            if (this._socket === socket) {
                this._onData(chunk);
            }
        });
        socket.on('error', (err) => {
            if (this._socket === socket) {
                this.link = 'failed';
                this._log.warn(`${this.path}: ${(err && err.code) || err}`);
            }
        });
        socket.on('close', () => {
            if (this._socket !== socket) {
                return;
            }
            this._socket = null;
            if (this.link === 'up') {
                this.link = 'failed';
            }
            this.status = null;
            this.emit('change');
            this._timer = setTimeout(() => {
                this._timer = null;
                this._connect();
            }, this.retryMs);
        });
    }

    _onData(chunk) {
        this._buf += chunk;
        let nl;
        while ((nl = this._buf.indexOf('\n')) >= 0) {
            const line = this._buf.slice(0, nl).trim();
            this._buf = this._buf.slice(nl + 1);
            if (!line) {
                continue;
            }
            let msg = null;
            try {
                msg = JSON.parse(line);
            } catch (e) {
                this._log.warn(`bad line from ${this.path}`);
            }
            if (msg && msg.ev === 'status') {
                this.status = msg;
                this.emit('change');
            }
        }
    }
}

module.exports = { BadgeControl, CTL_PATH, MODE_LABELS, dpfLine };
