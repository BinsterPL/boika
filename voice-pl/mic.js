// Derived from marilykinson-glitch/bmw-voice 7e7a4e8, modified for BimmerGPT PL. See NOTICE and LICENSE.
const os = require('os');
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const MGU_PYTHON = '/var/opt/mgu-python/current/bin/python3';
const SMARTX_HELPER = path.join(__dirname, 'capture.py');

const SMARTX_PROFILES = [
    {
        match: 'smartx_SpeechSink_CF_2MIC_6REF_c',
        hw: 'smartx:SpeechSink_CF_2MIC_6REF',
        rate: 24000,
        hwChannels: 8,
        amRoute: { sourceID: 129, sinkID: 387 },
        label: 'SpeechSink 2-Mic 6-Ref (B&W / Harman · 24kHz)',
        score: 99,
    },
    {
        match: 'smartx_SpeechSink_CF_2MIC_1REF_SPEECH_c',
        hw: 'smartx:SpeechSink_CF_2MIC_1REF_SPEECH',
        rate: 24000,
        hwChannels: 3,
        amRoute: { sourceID: 129, sinkID: 387 },
        label: 'SpeechSink 2-Mic 1-Ref (24kHz)',
        score: 97,
    },
    {
        match: 'smartx_SpeechSink_CF_1MIC_6REF_c',
        hw: 'smartx:SpeechSink_CF_1MIC_6REF',
        rate: 24000,
        hwChannels: 7,
        amRoute: { sourceID: 129, sinkID: 387 },
        label: 'SpeechSink 1-Mic 6-Ref (24kHz)',
        score: 93,
    },
    {
        match: 'smartx_SpeechSink_CF_1MIC_1REF_SPEECH_c',
        hw: 'smartx:SpeechSink_CF_1MIC_1REF_SPEECH',
        rate: 24000,
        hwChannels: 2,
        amRoute: { sourceID: 129, sinkID: 387 },
        label: 'SpeechSink 1-Mic 1-Ref (24kHz)',
        score: 91,
    },
    {
        match: 'smartx_VoiceNotesSink_CF_24_MONO_c',
        hw: 'smartx:VoiceNotesSink_CF_24_MONO',
        rate: 24000,
        hwChannels: 1,
        amRoute: { sourceID: 389, sinkID: 389 },
        label: 'VoiceNotesSink ECNR (24kHz)',
        score: 88,
    },
];

let lastWorkingHw = '';

function unlinkSafe(f) {
    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
}

function probeSmartxStack(opts) {
    const o = opts || {};
    const smartxDir = o.smartxDir || '/run/smartx';
    const pyBin = o.mguPython || MGU_PYTHON;
    const hasPython = fs.existsSync(pyBin);
    const streams = [];

    if (fs.existsSync(smartxDir)) {
        try {
            const entries = fs.readdirSync(smartxDir);
            SMARTX_PROFILES.forEach((p) => {
                if (entries.indexOf(p.match) >= 0) {
                    streams.push({
                        hw: p.hw,
                        rate: p.rate,
                        hwChannels: p.hwChannels,
                        amRoute: p.amRoute,
                        label: p.label,
                        score: (lastWorkingHw && p.hw === lastWorkingHw) ? (p.score + 20) : p.score,
                    });
                }
            });
        } catch (e) {}
    }
    streams.sort((a, b) => b.score - a.score);
    const best = streams[0] || null;
    return {
        hasSmartxHelper: hasPython && fs.existsSync(o.smartxHelper || SMARTX_HELPER),
        hasAlsaCapture: !!(hasPython && best),
        recommendedDevice: best ? best.hw : '',
        recommendedLabel: best ? best.label : 'Mô phỏng (Mac)',
        captureStreams: streams,
    };
}

module.exports={probeSmartxStack,MGU_PYTHON};
