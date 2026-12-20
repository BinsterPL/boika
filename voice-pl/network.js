// Derived from marilykinson-glitch/bmw-voice 7e7a4e8, modified for BimmerGPT PL. See NOTICE and LICENSE.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const https = require('https');
const http = require('http');
const dns = require('dns');

const SELF = 'bimmer-voice-pl';
const MAX_UID = 60000;
const MAINAPPS = [
    { root: '/usr/lib/oap-mainapp', hmi: 'HmiMain3D' },
    { root: '/usr/lib/oap-mainapp21', hmi: 'Hmi8' },
];

const lines = (f) => { try { return fs.readFileSync(f, 'utf8').split('\n'); } catch (e) { return []; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
const list = (d) => { try { return fs.readdirSync(d); } catch (e) { return []; } };
const isId = (n) => n > 0 && n === Math.floor(n);
const mkdirp = (d) => {
    if (fs.existsSync(d)) return;
    mkdirp(path.dirname(d));
    try { fs.mkdirSync(d); } catch (e) { if (e.code !== 'EEXIST') throw e; }
};

const NODE22_BIN = '/var/opt/jap-node22/current/bin/node';
const dnsCache = {};
const sharedHttpsAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 45000, maxSockets: 4 });


function clearDnsCache() {
    Object.keys(dnsCache).forEach((k) => { delete dnsCache[k]; });
}

function defaultFetchCmd() {
    if (fs.existsSync(NODE22_BIN)) {
        return [NODE22_BIN, '--max-http-header-size=65536', __filename, '--fetch'];
    }
    return [process.execPath, __filename, '--fetch'];
}

function workerCmdFromFetch(fetchCmd) {
    const arr = Array.isArray(fetchCmd) && fetchCmd.length >= 2 ? fetchCmd.slice() : defaultFetchCmd();
    arr[arr.length - 1] = '--worker';
    return arr;
}

function options(over) {
    return Object.assign({
        stateDir: '/var/opt/bimmer-voice-pl/state',
        etcDir: '/etc',
        oapRoot: '/var/opt/public/oap',
        toolRoot: '/var/opt',
        procDir: '/proc',
        mainapps: MAINAPPS,
        lease: '/run/mgu-uplink/lease.json',
        route: '/proc/net/route',
        fetchCmd: defaultFetchCmd(),
        noSetuid: false,
        baseUrl: '',
        dohEndpoints: null,
        log: () => {},
    }, over || {});
}

function mainappRanges(o) {
    const have = o.mainapps.filter((m) => fs.existsSync(path.join(m.root, 'config', 'base.json')));
    let m = have.length === 1 ? have[0] : null;
    if (have.length > 1) {
        const running = list(o.procDir).filter((n) => /^\d+$/.test(n)).map((n) => (lines(path.join(o.procDir, n, 'comm'))[0] || '').trim());
        const which = have.filter((x) => running.indexOf(x.hmi) >= 0);
        m = which.length === 1 ? which[0] : null;
    }
    const c = m && readJson(path.join(m.root, 'config', 'base.json'));
    if (!c) return null;
    const rse = c.usableUidsAndGidsRse || {};
    const ranges = [c.usableUidsAndGids].concat(Object.keys(rse).map((k) => rse[k]))
        .filter((r) => r && isId(Number(r.min)) && Number(r.max) >= Number(r.min))
        .map((r) => ({ min: Number(r.min), max: Number(r.max) }));
    return ranges.length ? { ranges, own: (Array.isArray(c.mainAppUids) ? c.mainAppUids : []).map(Number).filter(isId) } : null;
}

function takenIds(o, cfg, procs) {
    const ids = {};
    const add = (v) => { const n = Number(v); if (String(v).trim() !== '' && isId(n)) ids[n] = true; };
    lines(path.join(o.etcDir, 'passwd')).forEach((l) => { const f = l.split(':'); add(f[2] || ''); add(f[3] || ''); });
    lines(path.join(o.etcDir, 'group')).forEach((l) => add(l.split(':')[2] || ''));
    list(o.oapRoot).forEach((n) => { const m = /^oap_(\d+)$/.exec(n); if (m) add(m[1]); });
    const mgr = path.join(o.oapRoot, 'oap_12201');
    list(path.join(mgr, 'data', 'apps')).forEach((n) => {
        const e = readJson(path.join(mgr, 'data', 'apps', n));
        add(e && e.userId !== undefined ? e.userId : '');
    });
    lines(path.join(mgr, 'security', 'uids.txt')).forEach((l) => add(l.split('=')[0]));
    const dropins = path.join(o.toolRoot, 'mgu-uplink', 'uids.d');
    list(dropins).filter((n) => n !== SELF && !/^\./.test(n)).forEach((n) =>
        lines(path.join(dropins, n)).forEach((l) => l.split('#')[0].split(/[\s,]+/).forEach(add)));
    const upd = readJson(path.join(o.toolRoot, 'mgu-updater', 'state', 'uids.json')) || {};
    Object.keys(upd).forEach((k) => add(upd[k]));
    (cfg ? cfg.own : []).forEach(add);
    if (procs) {
        list(o.procDir).filter((n) => /^\d+$/.test(n)).forEach((pid) => lines(path.join(o.procDir, pid, 'status')).forEach((l) => {
            const m = /^[UG]id:\s+(.*)$/.exec(l);
            if (m) m[1].split(/\s+/).forEach(add);
        }));
    }
    return ids;
}

function writeIfChanged(file, text, mode) {
    try { if (fs.readFileSync(file, 'utf8') === text) return; } catch (e) { /* create */ }
    fs.writeFileSync(file + '.tmp', text, { mode });
    fs.renameSync(file + '.tmp', file);
}

function pickUid(o) {
    if (o && isId(o._cachedUid)) return o._cachedUid;
    const kept = Number((readJson(path.join(o.stateDir, 'uids.json')) || {}).fetch);
    const cfg = mainappRanges(o);
    const inRange = (u) => !!cfg && cfg.ranges.some((r) => u >= r.min && u <= r.max);
    let uid = null;
    if (isId(kept) && !takenIds(o, cfg, false)[kept] && !inRange(kept)) uid = kept;
    else if (cfg) {
        const all = takenIds(o, cfg, true);
        let u = Math.max.apply(null, cfg.ranges.map((r) => r.max)) + 1;
        while (u <= MAX_UID && (all[u] || inRange(u))) u++;
        if (u <= MAX_UID) { uid = u; o.log('internet uid: ' + u); }
    }
    if (uid === null) return null;
    if (!fs.existsSync(o.stateDir)) { mkdirp(path.dirname(o.stateDir)); fs.mkdirSync(o.stateDir, 0o700); }
    writeIfChanged(path.join(o.stateDir, 'uids.json'), JSON.stringify({ fetch: uid }) + '\n', 0o644);
    writeIfChanged(path.join(o.stateDir, 'internet-uids'), uid + '\n', 0o644);
    const uplink = path.join(o.toolRoot, 'mgu-uplink');
    if (fs.existsSync(path.join(uplink, 'current')) || fs.existsSync(path.join(uplink, 'uids.d'))) {
        try { mkdirp(path.join(uplink, 'uids.d')); writeIfChanged(path.join(uplink, 'uids.d', SELF), uid + '\n', 0o644); } catch (e) {}
    }
    if (o) o._cachedUid = uid;
    return uid;
}

function isUsableDnsIp(ip) {
    if (typeof ip !== 'string' || !/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
    if (ip === '0.0.0.0' || ip === '255.255.255.255') return false;
    // Exclude loopback (`127.*`), link-local (`169.254.*`), and BMW MGU internal OABR/VLAN (`160.48.*`)
    if (/^(?:127\.|169\.254\.|160\.48\.)/.test(ip)) return false;
    const parts = ip.split('.').map(Number);
    return parts.every((n) => n >= 0 && n <= 255);
}

function dnsServers(leaseFile, routeFile) {
    const out = [];
    const add = (ip) => {
        if (isUsableDnsIp(ip) && out.indexOf(ip) < 0) out.push(ip);
    };
    const lease = readJson(leaseFile || '/run/mgu-uplink/lease.json') || {};
    (lease.dns || []).forEach(add);
    // Keep public anycast DNS inside the primary race pool so dead local resolvers never starve lookup
    ['1.1.1.1', '8.8.8.8'].forEach(add);
    ['/run/connman/resolv.conf', '/var/run/connman/resolv.conf', '/etc/resolv.conf'].forEach((f) => {
        lines(f).forEach((l) => { const m = /^\s*nameserver\s+(\S+)/.exec(l); if (m) add(m[1]); });
    });
    lines(routeFile || '/proc/net/route').slice(1)
        .map((l) => l.trim().split(/\s+/))
        .filter((c) => c.length > 7 && c[1] === '00000000' && c[7] === '00000000')
        .forEach((c) => {
            const g = parseInt(c[2], 16);
            if (isFinite(g)) add([g & 255, (g >>> 8) & 255, (g >>> 16) & 255, (g >>> 24) & 255].join('.'));
        });
    return out;
}

module.exports={pickUid,options,dnsServers};
