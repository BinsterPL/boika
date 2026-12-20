'use strict';
// Adapted from bmw-voice car-control.js 7e7a4e8, GPL-3.0-or-later. See NOTICE.
// Retains selected audio, communication and climate bindings only.
const fs = require('fs');
const net = require('net');
const path = require('path');

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const CATALOG_PATH = env('BV_CATALOG', '/etc/oap/someip/someip-interfaces.json');
const SOMEIP_PATH = env('BV_SOMEIP', '/usr/lib/someip.node');

const APPMGMTS = [
    '/usr/lib/oap-mainapp/src/AppManagement/AppManagement.js',
    '/usr/lib/oap-mainapp21/src/AppManagement/AppManagement.js',
];

const NOOP_ENUM_PRIORITY = [
    'KEINE_AENDERUNG', 'KEINE_BEDIENUNG', 'NICHT_BETAETIGT', 'UNVERAENDERT',
    'NO_CHANGE', 'NO_ACTION', 'SIGNAL_UNGUELTIG', 'UNGUELTIG', 'UNBEFUELLT', 'INVALID', 'INIT',
];

function matchSingleEnumCandidate(enumDef, val) {
    if (!enumDef || !enumDef.items) return undefined;
    const items = enumDef.items;
    const keys = Object.keys(items);
    if (!keys.length) return val;

    if (typeof val === 'string') {
        if (items[val] !== undefined) return val;
        const up = val.toUpperCase();
        for (let i = 0; i < keys.length; i++) {
            if (keys[i].toUpperCase() === up) return keys[i];
        }
        if (val === '__NOOP__' || /SIGNAL_UNGUELTIG|KEINE_AENDERUNG/.test(up)) {
            for (let p = 0; p < NOOP_ENUM_PRIORITY.length; p++) {
                const tok = NOOP_ENUM_PRIORITY[p];
                for (let k = 0; k < keys.length; k++) {
                    if (keys[k].toUpperCase() === tok || keys[k].toUpperCase().indexOf(tok) >= 0) return keys[k];
                }
            }
            return undefined;
        }
        const numSuffixM = /^([A-Z0-9]+)_(\d+)$/.exec(up);
        if (numSuffixM) {
            const pref = numSuffixM[1];
            const num = Number(numSuffixM[2]);
            for (let i = 0; i < keys.length; i++) {
                const ku = keys[i].toUpperCase();
                if (ku.indexOf(pref) >= 0 && new RegExp('_' + num + '$').test(ku)) return keys[i];
            }
            for (let i = 0; i < keys.length; i++) {
                if (new RegExp('_' + num + '$').test(keys[i].toUpperCase())) return keys[i];
            }
            for (let i = 0; i < keys.length; i++) {
                if (items[keys[i]] === num) return keys[i];
            }
        }
        if (/^(EIN|AN|AKTIV|ACTIVE|ON)$|_AN$|_ACTIVE$/.test(up)) {
            for (let i = 0; i < keys.length; i++) {
                const ku = keys[i].toUpperCase();
                if (!/KEIN|NICHT|INAKTIV|AUS|OFF|UNGUELTIG/.test(ku) && /(^|_)(EIN|AKTIV|ACTIVE|AN|ON)$/.test(ku)) return keys[i];
            }
            for (let i = 0; i < keys.length; i++) {
                if (items[keys[i]] === 1) return keys[i];
            }
        }
        if (/^(AUS|OFF|INAKTIV|INACTIVE)$|_AUS$|_INACTIVE$/.test(up)) {
            for (let i = 0; i < keys.length; i++) {
                const ku = keys[i].toUpperCase();
                if (!/UNGUELTIG|PAUS/.test(ku) && /(^|_)(AUS|INAKTIV|INACTIVE|OFF)$/.test(ku)) return keys[i];
            }
            for (let i = 0; i < keys.length; i++) {
                if (items[keys[i]] === 0) return keys[i];
            }
        }
        if (/UMLUFT|FRISCHLUFT|SPORT|COMFORT|ECO|ADAPTIVE|MOTORSOUND/.test(up)) {
            const sub = up.replace(/^(?:MOTORSOUND_|FES_|MODE_)/, '');
            for (let i = 0; i < keys.length; i++) {
                if (keys[i].toUpperCase() === up) return keys[i];
            }
            for (let i = 0; i < keys.length; i++) {
                const ku = keys[i].toUpperCase();
                if (ku.indexOf(sub) >= 0 && !(sub === 'SPORT' && /PLUS|EXPERT/.test(ku))) return keys[i];
            }
        }
        return undefined;
    }

    for (let i = 0; i < keys.length; i++) {
        if (items[keys[i]] === val) return keys[i];
    }
    return undefined;
}

function enumKeyForValue(enumDef, val) {
    if (!enumDef || !enumDef.items) return val;
    const keys = Object.keys(enumDef.items);
    if (!keys.length) return val;
    if (Array.isArray(val)) {
        for (let i = 0; i < val.length; i++) {
            const hit = matchSingleEnumCandidate(enumDef, val[i]);
            if (hit !== undefined) return hit;
        }
    } else if (val !== undefined) {
        const hit = matchSingleEnumCandidate(enumDef, val);
        if (hit !== undefined) return hit;
    }
    if (enumDef.defaultValue !== undefined) {
        for (let j = 0; j < keys.length; j++) {
            if (enumDef.items[keys[j]] === enumDef.defaultValue) return keys[j];
        }
    }
    return keys[0];
}

function resolveTypeDef(datatypes, dataRef, depth) {
    if (!datatypes || !dataRef || (depth || 0) > 7) return null;
    const t = datatypes[dataRef];
    if (!t) return null;
    if (t.type === 'typedef' && t.dataRef) return resolveTypeDef(datatypes, t.dataRef, (depth || 0) + 1);
    return t;
}

function coerceByDataRef(datatypes, dataRef, val, depth, opts) {
    if (!datatypes || !dataRef || (depth || 0) > 7) return val;
    const o = opts || {};
    const t = datatypes[dataRef];
    if (!t) {
        if (val !== undefined) return val;
        if (dataRef === 'Bool' || dataRef === 'Boolean') return false;
        if (dataRef === 'String') return '';
        return 0;
    }
    if (t.type === 'typedef' && t.dataRef) {
        return coerceByDataRef(datatypes, t.dataRef, val !== undefined ? val : t.defaultValue, (depth || 0) + 1, o);
    }
    if (t.type === 'enum') {
        return enumKeyForValue(t, val !== undefined ? val : t.defaultValue);
    }
    if (t.type === 'struct' && Array.isArray(t.members)) {
        const out = {};
        const src = (val && typeof val === 'object') ? val : {};
        const srcKeys = Object.keys(src);
        const baseObj = (o.baseObj && typeof o.baseObj === 'object') ? o.baseObj : null;
        const aliases = Array.isArray(src._aliases) ? src._aliases : [];

        for (let i = 0; i < t.members.length; i++) {
            const mb = t.members[i];
            let raw = src[mb.name];
            let usedKey = raw !== undefined ? mb.name : '';

            if (raw === undefined) {
                const mbLow = mb.name.toLowerCase();
                for (let sk = 0; sk < srcKeys.length; sk++) {
                    const k = srcKeys[sk];
                    if (k === '_aliases') continue;
                    if (k.toLowerCase() === mbLow && src[k] !== undefined) {
                        raw = src[k];
                        usedKey = k;
                        break;
                    }
                }
            }
            if (raw === undefined && aliases.length) {
                for (let ai = 0; ai < aliases.length; ai++) {
                    const al = aliases[ai];
                    if (!al || !Array.isArray(al.names)) continue;
                    for (let ni = 0; ni < al.names.length; ni++) {
                        if (al.names[ni].toLowerCase() === mb.name.toLowerCase()) {
                            raw = al.value;
                            usedKey = '_alias';
                            break;
                        }
                    }
                    if (raw !== undefined) break;
                }
            }
            if (usedKey && o.matchedKeys) o.matchedKeys[usedKey] = true;

            if (raw === undefined) {
                if (baseObj && baseObj[mb.name] !== undefined) {
                    out[mb.name] = coerceByDataRef(datatypes, mb.dataRef, baseObj[mb.name], (depth || 0) + 1, { commandStruct: false });
                    continue;
                }
                if (o.commandStruct) {
                    const resolved = resolveTypeDef(datatypes, mb.dataRef, 0);
                    if (resolved && resolved.type === 'enum') {
                        const noopKey = matchSingleEnumCandidate(resolved, '__NOOP__');
                        if (noopKey !== undefined) {
                            out[mb.name] = noopKey;
                            continue;
                        }
                    } else if (mb.defaultValue === undefined && (!resolved || resolved.type === 'number' || resolved.type === 'integer' || !resolved.type)
                        && !/Bool|String/i.test(String(mb.dataRef))
                        && /temp|target|stage|level|stufe|intensity|blower|colour|color|bright|pos|shd|esh/i.test(mb.name)) {
                        out[mb.name] = 255;
                        continue;
                    }
                }
                raw = mb.defaultValue;
            }
            out[mb.name] = coerceByDataRef(datatypes, mb.dataRef, raw, (depth || 0) + 1, { commandStruct: o.commandStruct });
        }
        return out;
    }
    if (t.type === 'array' && t.dataRef) {
        const arr = Array.isArray(val) ? val : [];
        return arr.map((item) => coerceByDataRef(datatypes, t.dataRef, item, (depth || 0) + 1, o));
    }
    return val !== undefined ? val : (t.defaultValue !== undefined ? t.defaultValue : 0);
}

function loadIFConfigGenerator() {
    for (let i = 0; i < APPMGMTS.length; i++) {
        if (!fs.existsSync(APPMGMTS[i])) continue;
        const bundleText = fs.readFileSync(APPMGMTS[i], 'utf8');
        const m = /"someip-interfaces-generator\/IFConfigGenerator(?:\.js)?":(\d+)/.exec(bundleText);
        const tail = /,\{\},\[\d+\]\)\s*;?\s*$/;
        if (m && tail.test(bundleText)) {
            const bundleReq = new Function('require', 'return ' + bundleText.replace(tail, ',{},[])'))(require);
            return bundleReq(m[1]);
        }
        const start = bundleText.indexOf('/*** "./node_modules/mgu-IFA/IFConfigGenerator.js":');
        if (start >= 0) {
            const firstFn = bundleText.indexOf('function(', start);
            const end = bundleText.indexOf('\n/***/ }),', firstFn);
            if (firstFn >= 0 && end > firstFn) {
                const mod = { exports: {} };
                const fn = new Function('return (' + bundleText.slice(firstFn, end) + ')')();
                fn(mod, mod.exports, function (id) { return require(id); });
                if (mod.exports && typeof mod.exports.generate === 'function') return mod.exports;
            }
        }
    }
    return null;
}


function isCallStateActive(v, depth) {
    const d = depth || 0;
    if (v === null || v === undefined || d > 4) return false;
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v > 1 && v < 32;
    if (typeof v === 'string') {
        const u = v.toUpperCase();
        if (/IDLE|NONE|INACTIVE|DISCONNECT|TERMINAT|ENDED|RELEASED|OFF|INVALID|UNKNOWN|NO_CALL|NOCALL/.test(u)) return false;
        return /RING|DIAL|ALERT|INCOM|OUTGO|ACTIVE|HELD|HOLD|CONNECT|WAIT|CALLING|BUSY/.test(u);
    }
    if (Array.isArray(v)) return v.some((x) => isCallStateActive(x, d + 1) === true);
    if (typeof v === 'object') {
        const keys = ['state', 'callState', 'status', 'value', 'active', 'isActive'];
        for (let i = 0; i < keys.length; i++) {
            if (Object.prototype.hasOwnProperty.call(v, keys[i])) return isCallStateActive(v[keys[i]], d + 1) === true;
        }
        return Object.keys(v).some((k) => isCallStateActive(v[k], d + 1) === true);
    }
    return false;
}

class CarController {


 constructor(opts){
  this.opts=Object.assign({catalogPath:CATALOG_PATH,someipPath:SOMEIP_PATH},opts);
  this.state={liveCar:false,callActive:false,reverse:false,media:{}};
  this._nativeChain=Promise.resolve();this._overlayChain=Promise.resolve();
  this.players=Object.create(null);this.musicEpoch=0;
  this.proxies={};this.availability={};this.proxyIfaceMap={};this.phone=false;this.projected=false;
 }
    log(msg) {
        if (this.opts.onLog) this.opts.onLog(msg);
    }

    /** Serialize all C++ `someip.node` operations onto fresh `setImmediate` ticks (prevents C++ futex deadlocks). */
    nativeTick(fn) {
        const step = () => new Promise((resolve, reject) => {
            setImmediate(() => {
                try { Promise.resolve(fn()).then(resolve, reject); } catch (e) { reject(e); }
            });
        });
        const p = this._nativeChain.then(step, step);
        this._nativeChain = p.catch(() => {});
        return p;
    }


    async isProxyAvailable(key) {
        const px = this.proxies[key];
        if (!px) return false;
        if (typeof px.isAvailable !== 'function') return this.availability[key] === true;
        try { return !!(await this.nativeTick(() => px.isAvailable())); } catch (e) { return false; }
    }


    coerceFieldPayload(proxyKey, fieldName, payload, opts) {
        if (!this.db || !this.db.datatypes || !this.db.interfaces) return payload;
        const ifaceName = this.proxyIfaceMap[proxyKey];
        const iv = ifaceName && this.db.interfaces[ifaceName];
        const fd = iv && iv.fields && iv.fields[fieldName];
        if (!fd || !fd.dataRef) return payload;
        return coerceByDataRef(this.db.datatypes, fd.dataRef, payload, 0, opts);
    }

    coerceMethodArgs(proxyKey, methodName, rawArgs) {
        if (!this.db || !this.db.datatypes || !this.db.interfaces) return rawArgs || {};
        const ifaceName = this.proxyIfaceMap[proxyKey];
        const iv = ifaceName && this.db.interfaces[ifaceName];
        const md = iv && iv.methods && iv.methods[methodName];
        if (!md || !Array.isArray(md.inputs)) return rawArgs || {};
        const src = (rawArgs && typeof rawArgs === 'object') ? rawArgs : {};
        const out = {};
        for (let i = 0; i < md.inputs.length; i++) {
            const inp = md.inputs[i];
            out[inp.name] = coerceByDataRef(this.db.datatypes, inp.dataRef, src[inp.name], 0);
        }
        return out;
    }


    async callMethodIfAvailable(proxyKey, methodName, payload, timeoutMs, guard) {
        if (!(await this.isProxyAvailable(proxyKey))) return { ok: false, reason: 'unavailable' };
        const px = this.proxies[proxyKey];
        const coercedArgs = this.coerceMethodArgs(proxyKey, methodName, payload);
        const ifaceName = this.proxyIfaceMap[proxyKey];
        const iv = this.db && this.db.interfaces && ifaceName && this.db.interfaces[ifaceName];
        const md = iv && iv.methods && iv.methods[methodName];
        const isFireAndForget = !!(md && (md.fireAndForget || md.methodType === 'fireAndForget'));
        try {
            const res = await this.nativeTick(() => { if (guard) guard(); return px.callMethod(methodName, coercedArgs, timeoutMs || 2800); });
            return { ok: true, response: res };
        } catch (e) {
            const msg = (e && e.message) ? String(e.message) : String(e || '');
            const isTimeout = /timeout|timed?\s*out/i.test(msg);
            if (isFireAndForget && isTimeout) {
                return { ok: true, response: null, fireAndForget: true };
            }
            if (proxyKey !== 'speechPrompter' && proxyKey !== 'voicePrompt' && proxyKey !== 'speechRecognizer') {
                this.log('ERR call ' + proxyKey + '.' + methodName + ': ' + msg);
            }
            return { ok: false, error: msg, timedOut: isTimeout };
        }
    }

    async closeSpeechDialog(guard) {
        const name=this.proxyIfaceMap.speechDialog;
        const iface=name&&this.db.interfaces[name];
        if(!iface||!iface.methods)return false;
        for(const m of ['abortDialog','cancelDialog','stopDialog','abort']){
            const spec=iface.methods[m];
            if(!spec||!Array.isArray(spec.inputs)||spec.inputs.length)continue;
            guard();
            const r=await this.callMethodIfAvailable('speechDialog',m,{},180,guard);
            return r.ok;
        }
        return false;
    }

    async connectAudioRoute(amRoute) {
        if (!amRoute || !(await this.isProxyAvailable('audioCmd'))) return null;
        try {
            const cur = await this.nativeTick(() => this.proxies.audioCmd.getValue('listOfMainConnections', 1200));
            const conns = (cur && cur.mainConnections) || (Array.isArray(cur) ? cur : []);
            for (let i = 0; i < conns.length; i++) {
                const c = conns[i];
                if (c && Number(c.sourceID) === amRoute.sourceID && Number(c.sinkID) === amRoute.sinkID) {
                    return { connId: Number(c.mainConnectionID), created: false };
                }
            }
        } catch (e) {}
        const r = await this.callMethodIfAvailable('audioCmd', 'connect', {
            sourceID: amRoute.sourceID,
            sinkID: amRoute.sinkID,
        }, 2000);
        if (r.ok && r.response && typeof r.response.mainConnectionID === 'number' && r.response.mainConnectionID > 0) {
            return { connId: r.response.mainConnectionID, created: r.response.amError === 0 || r.response.amError === "E_OK" };
        }
        return null;
    }

    async disconnectAudioRoute(connId) {
        if (!connId || connId <= 0) return;
        await this.callMethodIfAvailable('audioCmd', 'disconnect', { mainConnectionID: connId }, 1500);
    }


    activeMusic(){
        const active=Object.keys(this.players).filter(k=>this.players[k]);
        return active.length===1?active[0]:null;
    }

    async getLiveMainSinkInfo(timeoutMs) {
        if (!(await this.isProxyAvailable('audioCmd'))) return null;
        try {
            const sinks = await this.callMethodIfAvailable('audioCmd', 'getListMainSinks', {}, timeoutMs || 1500);
            const list = (sinks && sinks.ok && sinks.response && sinks.response.listMainSinks) || [];
            for (let i = 0; i < list.length; i++) {
                if (list[i] && Number(list[i].sinkID) === 1 && typeof list[i].volume === 'number') {
                    const muteRaw = String(list[i].muteState || '').toUpperCase();
                    const muted = list[i].muteState === 1 || muteRaw === 'MS_MUTED' || muteRaw === 'MUTED';
                    this.state.media.volumePercent = list[i].volume;
                    this.state.media.muted = muted;
                    const knownMute=muted||list[i].muteState===2||muteRaw==='MS_UNMUTED'||muteRaw==='UNMUTED';
                    return { volume: list[i].volume, muted, knownMute };
                }
            }
        } catch (e) {}
        return null;
    }


    playOverlayWav(wavPath, durationMs, opts) {
        const o = opts || {};
        const tailMs = (typeof o.tailMs === 'number' && o.tailMs >= 0) ? o.tailMs : 420;
        const task = async () => {
            if (!wavPath || !fs.existsSync(wavPath) || this.state.callActive) return false;
            if (!(await this.isProxyAvailable('audioCmd')) || !(await this.isProxyAvailable('mediaOverlay'))) {
                return false;
            }
            let connId = null;
            let created = false;
            try {
                // Connect OapGenericOverlay (1048) -> MediaSink_Front (1024)
                let connRes = null;
                for (let i = 0; i < 3; i++) {
                    if (i > 0) await new Promise((r) => setTimeout(r, 180));
                    connRes = await this.callMethodIfAvailable('audioCmd', 'connect', {
                        sourceID: 1048,
                        sinkID: 1024,
                    }, 2500);
                    const amErr = connRes && connRes.response && connRes.response.amError;
                    if (connRes && connRes.ok && (amErr === 'E_OK' || amErr === 'E_ALREADY_EXISTS' || amErr === 0)) {
                        connId = connRes.response.mainConnectionID;
                        created = (amErr === 'E_OK' || amErr === 0);
                        break;
                    }
                }
                if (connId === null || connId === undefined) return false;

                if(o.guard)o.guard();
                const pf = await this.callMethodIfAvailable('mediaOverlay', 'playFile', {
                    path: wavPath,
                    languageCode: 7695972,
                }, 3000, o.guard);
                if (!pf || !pf.ok || (pf.response && pf.response.EntError && pf.response.EntError !== 'OK' && pf.response.EntError !== 0)) {
                    return false;
                }
                const waitMs = Math.max(180, Math.min(9000, (Number(durationMs) || 2600) + tailMs));
                await new Promise((r) => setTimeout(r, waitMs));
                return true;
            } catch (e) {
                this.log('overlay TTS warn: ' + e.message);
                return false;
            } finally {
                if (created && connId !== null && connId !== undefined && connId > 0) {
                    await this.disconnectAudioRoute(connId).catch(() => {});
                }
            }
        };
        const p = this._overlayChain.then(task, task);
        this._overlayChain = p.catch(() => {});
        return p;
    }

    async initHardwareBus() {
        this.failure = {};
        let someip, db, gen;
        try { someip = require(this.opts.someipPath); }
        catch (e) {
            try { someip = require('someip'); }
            catch (err) { throw Error('V01 Brak modulu SOME/IP'); }
        }
        try { db = JSON.parse(fs.readFileSync(this.opts.catalogPath, 'utf8')); }
        catch (e) { throw Error('V02 Blad katalogu SOME/IP'); }
        if (!db || !db.interfaces) throw Error('V02 Brak interfejsow');
        try { gen = loadIFConfigGenerator(); } catch (e) {}
        if (!gen || typeof gen.generate !== 'function') throw Error('V03 Brak IFConfigGenerator');

        const bindings = [];
        let steeringSubscribed = false;
        const addBinding = (key, ifaceName, fieldNames, methodNames, onField, instanceHint, opts) => {
            bindings.push({ key, ifaceName, fieldNames: fieldNames || [], methodNames: methodNames || [], onField: onField || null, instanceHint, opts: opts || {} });
        };


        addBinding('voiceCall','de.bmw.infotainment.connectivity.telephony.VoiceCall',['state'],[],(f,v)=>{
            this.phone=isCallStateActive(v);this.state.callActive=this.phone||this.projected;
        });
        addBinding('carplay','de.bmw.infotainment.a4a.carplay.CarPlayManager',['projectedTelephonyActive'],[],(f,v)=>{
            this.projected=v===1||isCallStateActive(v);this.state.callActive=this.phone||this.projected;
        });
        addBinding('gear','de.bmw.infrastructure.VehicleInformation',['DataPowerTrain2'],[],(f,v)=>{
            const g=v&&v.statusGearSelectionDrive;this.state.reverse=g===2||g==='R';
        });
        addBinding('steering','de.bmw.infotainment.controlelements.SteeringWheelPushButton',['statusPTTButton1'],[],
          (f,v,initial)=>{if(!initial)this.opts.button(v);});
        addBinding('climate','de.bmw.infotainment.climate.Climate2',
          ['statusAirConditionDRStatus','statusAirConditionPSStatus','operationAirConditioningFront'],[],null,'1',{noSubscribe:true});
        addBinding('audioCmd','org.genivi.am.commandinterface.CommandControl',['listOfMainConnections'],
          ['connect','disconnect','getListMainSinks','setVolume'],null,'1');
        addBinding('mediaOverlay','de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer',[],['playFile'],null,'OapGenericOverlay');
        addBinding('voicePrompt','de.bmw.infotainment.speech.voiceprompt.VoicePrompt',[],['abort']);
        addBinding('speechDialog','de.bmw.infotainment.speech.dialog.Dialog',['dialogState'],['abortDialog','cancelDialog','stopDialog','abort'],
          (f,v,initial)=>{if(!initial && this.opts.dialog)this.opts.dialog(v);},'HMISpeechHU');
        addBinding('speechRecognizer','de.bmw.infotainment.speech.recognizer.Recognizer',[],['abortRecognition'],null,'PALSpeechHU');
        addBinding('speechPrompter','de.bmw.infotainment.speech.prompter.Prompter',[],['abortPrompt'],null,'PALSpeechHU');
        const mergedProxies = {};
        const slimInterfaces = {};
        for (let bi = 0; bi < bindings.length; bi++) {
            const b = bindings[bi];
            const iv = db.interfaces[b.ifaceName];
            if (!iv) continue;
            slimInterfaces[b.ifaceName] = iv;
            const entry = mergedProxies[b.ifaceName] || { instances: '*', attributes: {}, methods: [] };
            b.resolvedAttrs = {};
            b.fieldNames.forEach((f) => {
                const fd = iv.fields && iv.fields[f];
                if (!fd) return;
                let fl = '';
                if (fd.getter && fd.getter.id) fl += 'r';
                if (!b.opts.noSubscribe && fd.notifier && fd.notifier.id) fl += 's';
                if (f === 'operationAirConditioningFront' && fd.setter && fd.setter.id) fl += 'w';
                if (fl) {
                    b.resolvedAttrs[f] = fl;
                    const prev = entry.attributes[f] || '';
                    let union = prev;
                    for (let ci = 0; ci < fl.length; ci++) {
                        if (union.indexOf(fl.charAt(ci)) < 0) union += fl.charAt(ci);
                    }
                    entry.attributes[f] = union;
                }
            });
            b.methodNames.forEach((m) => {
                if (iv.methods && iv.methods[m] && entry.methods.indexOf(m) < 0) entry.methods.push(m);
            });
            if (Object.keys(entry.attributes).length || entry.methods.length) {
                if (!Object.keys(entry.attributes).length) delete entry.attributes;
                if (!entry.methods.length) delete entry.methods;
                mergedProxies[b.ifaceName] = entry;
            }
        }

        // Keep playerState bindings separate from the original overlay proxy.
        const media='de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer';
        const fd=slimInterfaces[media]&&slimInterfaces[media].fields&&slimInterfaces[media].fields.playerState;
        if(fd&&fd.getter&&fd.notifier){
            try{
                const config=gen.generate(db,{proxies:{[media]:{instances:'*',attributes:{playerState:'rs'}}},services:{}})||{};
                const cfg=config[media]||config[media.replace(/\./g,'_')];
                const instances=Object.keys((cfg&&cfg.instances)||{});
                const allowed=instances.filter(id=>/^(CarPlayMedia|ExternalDeviceBtA|AndroidAutoProjected|OapGenericMedia|Tuner\w*|UsbMedia\w*|InternalMedia\w*)$/.test(id)).slice(0,9);
                for(const id of allowed){
                    const key='music_'+id;
                    const onField=(field,value)=>{
                        const playing=require('./duck').playing(value);
                        if(playing!==!!this.players[key])this.musicEpoch++;
                        this.players[key]=playing;
                    };
                    bindings.push({key,ifaceName:media,instanceHint:id,onField,resolvedAttrs:{playerState:'rs'},musicConfig:cfg});
                }
            }catch(e){this.log('Music state unavailable');}
        }
        this.db = { datatypes: db.datatypes, interfaces: slimInterfaces };
        // Isolate optional interfaces. Some ID7 generators use underscore-separated keys.
        for (const b of bindings) {
            const iface = b.ifaceName;
            const entry = mergedProxies[iface];
            const fail = reason => { this.failure[b.key] = reason; };
            if (!entry) { fail('brak w katalogu'); continue; }
            let cfg=b.musicConfig;
            if(!cfg)try {
                const generated = gen.generate(db, {proxies:{[iface]:Object.assign({},entry,{
                    instances:b.instanceHint || '*' 
                })},services:{}}) || {};
                cfg = generated[iface] || generated[iface.replace(/\./g,'_')];
                if (!cfg) {
                    const keys = Object.keys(generated);
                    if (keys.length===1 && keys[0].split(/[._]/).pop()===iface.split('.').pop()) cfg=generated[keys[0]];
                }
            } catch (e) { fail('generator'); continue; }
            if (!cfg) { fail('konfiguracja'); continue; }
            const inst = b.instanceHint || (cfg.instances && cfg.instances['1'] ? '1' : Object.keys(cfg.instances || {})[0]) || '1';
            if (cfg.instances && !Object.prototype.hasOwnProperty.call(cfg.instances,inst)) {
                fail('instancja'); continue;
            }
            const px = await this.nativeTick(async () => {
                const proxy = await someip.buildProxy(cfg,String(inst));
                await proxy.init();
                return proxy;
            }).catch(()=>null);
            if (!px) { fail('inicjalizacja'); continue; }
            if (typeof px.subscribeToAvailability === 'function') {
                await this.nativeTick(()=>px.subscribeToAvailability(up=>{
                    this.availability[b.key] = !!up;
                    if(!up&&b.musicConfig)b.onField('playerState',null);
                    if (up && b.onField) {
                        for (const f of Object.keys(b.resolvedAttrs)) {
                            if (b.resolvedAttrs[f].includes('r')) {
                                this.nativeTick(()=>px.getValue(f,2500)).then(v=>b.onField(f,v,true)).catch(()=>{});
                            }
                        }
                    }
                })).catch(()=>{});
            }
            this.proxies[b.key] = px;
            this.proxyIfaceMap[b.key] = b.ifaceName;
            this.state.liveCar = true;
            if (b.onField && b.resolvedAttrs) {
                const attrKeys = Object.keys(b.resolvedAttrs);
                for (let fk = 0; fk < attrKeys.length; fk++) {
                    const fname = attrKeys[fk];
                    const flags = b.resolvedAttrs[fname];
                    if (flags.indexOf('s') >= 0) {
                        const subscribed = await this.nativeTick(() => px.subscribe({
                                    name: fname,
                                    onReceive: (val) => { try { b.onField(fname, val, false); } catch (e) {} },
                                })).then(v => v !== false, () => false);
                        if (b.key === 'steering' && fname === 'statusPTTButton1') steeringSubscribed = subscribed;
                    }
                    if (flags.indexOf('r') >= 0) {
                        this.nativeTick(() => px.getValue(fname, 2500))
                            .then((val) => { try { b.onField(fname, val, true); } catch (e) {} })
                            .catch(() => {});
                    }
                }
            }
        }


        if (!steeringSubscribed && this.proxies.steering) this.failure.steering='brak subskrypcji PTT';
        return steeringSubscribed && !!this.proxies.steering;
    }
}
module.exports={CarController,resolveTypeDef};
