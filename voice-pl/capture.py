# Derived from marilykinson-glitch/bmw-voice 7e7a4e8, modified for BimmerGPT PL. See NOTICE and LICENSE.
import array
import collections
import ctypes
import json
import math
import os
import signal
import sys
import threading
import time
import wave

SND_PCM_STREAM_CAPTURE = 1
SND_PCM_NONBLOCK = 1
SND_PCM_FORMAT_S16_LE = 2
SND_PCM_ACCESS_RW_INTERLEAVED = 3
EAGAIN = -11

STOP_FLAG = False


def _handle_sig(_signum, _frame):
    global STOP_FLAG
    STOP_FLAG = True


signal.signal(signal.SIGTERM, _handle_sig)
signal.signal(signal.SIGINT, _handle_sig)


def _emit_json(obj):
    try:
        sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    except OSError:
        pass


def _load_asound():
    asound = ctypes.CDLL("libasound.so.2")
    asound.snd_strerror.argtypes = [ctypes.c_int]
    asound.snd_strerror.restype = ctypes.c_char_p
    asound.snd_pcm_open.argtypes = [ctypes.POINTER(ctypes.c_void_p), ctypes.c_char_p, ctypes.c_int, ctypes.c_int]
    asound.snd_pcm_open.restype = ctypes.c_int
    asound.snd_pcm_nonblock.argtypes = [ctypes.c_void_p, ctypes.c_int]
    asound.snd_pcm_nonblock.restype = ctypes.c_int
    asound.snd_pcm_set_params.argtypes = [
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_uint,
        ctypes.c_uint,
        ctypes.c_int,
        ctypes.c_uint,
    ]
    asound.snd_pcm_set_params.restype = ctypes.c_int
    asound.snd_pcm_prepare.argtypes = [ctypes.c_void_p]
    asound.snd_pcm_prepare.restype = ctypes.c_int
    asound.snd_pcm_start.argtypes = [ctypes.c_void_p]
    asound.snd_pcm_start.restype = ctypes.c_int
    asound.snd_pcm_readi.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
    asound.snd_pcm_readi.restype = ctypes.c_long
    asound.snd_pcm_recover.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int]
    asound.snd_pcm_recover.restype = ctypes.c_int
    asound.snd_pcm_close.argtypes = [ctypes.c_void_p]
    asound.snd_pcm_close.restype = ctypes.c_int
    return asound


def _open_alsa_capture(asound, device, hw_rate, hw_ch):
    pcm = ctypes.c_void_p()
    rc = asound.snd_pcm_open(ctypes.byref(pcm), device.encode("utf-8"), SND_PCM_STREAM_CAPTURE, SND_PCM_NONBLOCK)
    if rc < 0:
        err = asound.snd_strerror(rc).decode("utf-8", "replace")
        raise RuntimeError(f"snd_pcm_open({device}): {err} ({rc})")
    asound.snd_pcm_nonblock(pcm, 1)
    rc = asound.snd_pcm_set_params(
        pcm,
        SND_PCM_FORMAT_S16_LE,
        SND_PCM_ACCESS_RW_INTERLEAVED,
        hw_ch,
        hw_rate,
        1,
        120000,
    )
    if rc < 0:
        asound.snd_pcm_close(pcm)
        err = asound.snd_strerror(rc).decode("utf-8", "replace")
        raise RuntimeError(f"snd_pcm_set_params({device}, ch={hw_ch}, rate={hw_rate}): {err} ({rc})")
    if asound.snd_pcm_prepare(pcm) < 0:
        asound.snd_pcm_close(pcm)
        raise RuntimeError("prepare")
    return pcm


def _extract_pcm_and_ref_db(raw, got, hw_ch, out_channels):
    """Extract 1/2 mic channels + compute speaker reference channel dB (if hw_ch >= 3)."""
    ref_db = -90.0
    if hw_ch >= 3 and got >= 16:
        all_s = array.array("h")
        all_s.frombytes(raw)
        if sys.byteorder != "little":
            all_s.byteswap()
        # Channel index 2 is ReferenceInput1 (Harman / B&W speaker loopback)
        ref_sub = all_s[2 :: hw_ch * 4]
        if ref_sub:
            ref_rms = math.sqrt(sum(x * x for x in ref_sub) / len(ref_sub)) / 32768.0
            ref_db = round(20.0 * math.log10(ref_rms), 1) if ref_rms > 1e-5 else -90.0

    if hw_ch == out_channels:
        return raw, ref_db
    bytes_per_frame = hw_ch * 2
    sample_bytes = 4 if out_channels == 2 else 2
    out = bytearray()
    for f in range(got):
        off = f * bytes_per_frame
        out.extend(raw[off : off + sample_bytes])
    return bytes(out), ref_db


def _speech_band_db_peak_zcr(pcm_bytes, channels=1):
    """
    Measure human speech band (600-5000 Hz) RMS dBFS, peak, and zero-crossing rate.
    Uses difference filter y[k] = 0.70 * (s[k] - s[k-2]) on 12 kHz decimated PCM:
      |H(f)| = 1.40 * |sin(pi * f / 6000)|
      -> Attenuates <150 Hz truck/tire/exhaust rumble by 21..32 dB & notches 6 kHz AC hiss,
         while passing 1000-4500 Hz human voice ("Hey BMW" & Vietnamese formants) cleanly.
    """
    samples = array.array("h")
    samples.frombytes(pcm_bytes)
    if sys.byteorder != "little":
        samples.byteswap()
    n = len(samples)
    if n < 16:
        return -90.0, 0, 0.0

    def _chan_stats(sub):
        m = len(sub)
        if m < 6:
            return -90.0, 0, 0.0
        sq_sum = 0.0
        pk = 0
        zc = 0
        prev_y = 0.0
        cnt = m - 2
        for k in range(2, m):
            y = (sub[k] - sub[k - 2]) * 0.70
            ay = abs(y)
            if ay > pk:
                pk = ay
            sq_sum += y * y
            if (y >= 0.0 and prev_y < 0.0) or (y < 0.0 and prev_y >= 0.0):
                zc += 1
            prev_y = y
        rms = math.sqrt(sq_sum / float(cnt)) / 32768.0
        db = 20.0 * math.log10(rms) if rms > 1e-5 else -90.0
        return round(db, 1), int(min(32767, round(pk))), round(zc / float(cnt), 3)

    if channels == 2 and n >= 16:
        # Step by 4 interleaved int16s -> 12 kHz per channel when hw_rate == 24 kHz
        db_l, pk_l, zcr_l = _chan_stats(samples[0::4])
        db_r, pk_r, zcr_r = _chan_stats(samples[1::4])
        if db_l >= db_r:
            return db_l, max(pk_l, pk_r), zcr_l
        return db_r, max(pk_l, pk_r), zcr_r

    sub = samples[::2] if n >= 32 else samples
    return _chan_stats(sub)


def _fast_chunk_db_and_peak(pcm_bytes, channels=1):
    db, pk, _ = _speech_band_db_peak_zcr(pcm_bytes, channels)
    return db, pk


def _highpass_speech_samples(samples, channels):
    """1st-order ~175 Hz high-pass filter at 16 kHz to strip road/truck sub-bass before auto-gain & STT."""
    n = len(samples)
    if n < 4:
        return samples
    out = array.array("h", [0] * n)
    alpha = 0.932
    if channels == 2:
        xl = samples[0]
        xr = samples[1]
        yl = 0.0
        yr = 0.0
        for i in range(0, n - 1, 2):
            sl = samples[i]
            sr = samples[i + 1]
            yl = (sl - xl) + alpha * yl
            yr = (sr - xr) + alpha * yr
            xl = sl
            xr = sr
            out[i] = max(-32767, min(32767, int(yl)))
            out[i + 1] = max(-32767, min(32767, int(yr)))
        return out
    xp = samples[0]
    yp = 0.0
    for i in range(n):
        s = samples[i]
        yp = (s - xp) + alpha * yp
        xp = s
        out[i] = max(-32767, min(32767, int(yp)))
    return out


def _measure_snr_and_floor(samples, out_channels, out_rate):
    if not samples:
        return 0.0, -90.0
    win = max(240, int(out_rate * 0.06)) * max(1, out_channels)
    dbs = []
    step = 2 * max(1, out_channels)
    for i in range(0, len(samples), win):
        seg = samples[i : i + win : step]
        if len(seg) < 16:
            continue
        # Evaluate syllabic SNR in the human speech band so <180 Hz truck bumps never fake high SNR
        sq = 0.0
        cnt = len(seg) - 1
        for k in range(1, len(seg)):
            d = (seg[k] - seg[k - 1]) * 0.72
            sq += d * d
        rms = math.sqrt(sq / float(max(1, cnt))) / 32768.0
        dbs.append(20.0 * math.log10(rms) if rms > 1e-5 else -90.0)
    if not dbs:
        return 0.0, -90.0
    dbs.sort()
    p20 = dbs[int(len(dbs) * 0.20)]
    p90 = dbs[min(len(dbs) - 1, int(len(dbs) * 0.90))]
    return round(max(0.0, p90 - p20), 1), round(p20, 1)


def _condition_and_boost_pcm(pcm_bytes, out_channels, out_rate=24000):
    samples = array.array("h")
    samples.frombytes(pcm_bytes)
    if sys.byteorder != "little":
        samples.byteswap()
    if not samples:
        return pcm_bytes, out_channels, out_rate, 0, 0.0

    if out_channels == 2 and len(samples) >= 4:
        left = samples[0::2]
        right = samples[1::2]
        peak_l = max((abs(x) for x in left), default=0)
        peak_r = max((abs(x) for x in right), default=0)
        if peak_r < 25 and peak_l >= 60:
            samples = left
            out_channels = 1
            peak = peak_l
        elif peak_l < 25 and peak_r >= 60:
            samples = right
            out_channels = 1
            peak = peak_r
        else:
            peak = max(peak_l, peak_r)
    else:
        peak = max((abs(x) for x in samples), default=0)

    if out_rate == 24000 and len(samples) >= 12:
        # Clean linear-interpolated 3:2 downsampling (24 kHz -> 16 kHz) to avoid nearest-neighbor
        # jitter/aliasing that distorts Vietnamese vowel formants and tones.
        if out_channels == 1:
            n_in = len(samples)
            out_len = (n_in * 2) // 3
            rs = array.array("h", [0] * out_len)
            for i in range(out_len):
                if (i & 1) == 0:
                    rs[i] = samples[(i // 2) * 3]
                else:
                    base = (i // 2) * 3 + 1
                    nxt = base + 1 if (base + 1) < n_in else base
                    rs[i] = (samples[base] + samples[nxt]) >> 1
            samples = rs
            out_rate = 16000
        elif out_channels == 2:
            in_f = len(samples) // 2
            out_f = (in_f * 2) // 3
            rs = array.array("h", [0] * (out_f * 2))
            for i in range(out_f):
                if (i & 1) == 0:
                    s0 = ((i // 2) * 3) * 2
                    rs[i * 2] = samples[s0]
                    rs[i * 2 + 1] = samples[s0 + 1]
                else:
                    f1 = (i // 2) * 3 + 1
                    f2 = f1 + 1 if (f1 + 1) < in_f else f1
                    rs[i * 2] = (samples[f1 * 2] + samples[f2 * 2]) >> 1
                    rs[i * 2 + 1] = (samples[f1 * 2 + 1] + samples[f2 * 2 + 1]) >> 1
            samples = rs
            out_rate = 16000

    samples = _highpass_speech_samples(samples, out_channels)
    peak = max((abs(x) for x in samples), default=0)

    snr_db, floor_db = _measure_snr_and_floor(samples, out_channels, out_rate)
    # Boost quiet driver speech even in noisy AC/road cabin (`snr_db >= 3.2`), while avoiding boosting pure hiss
    if 80 <= peak < 18000 and snr_db >= 3.2:
        gain = min(12.0, 21000.0 / float(peak))
        if floor_db > -80.0:
            max_noise_gain = 10.0 ** ((-34.0 - floor_db) / 20.0)
            gain = min(gain, max(1.0, max_noise_gain))
        if gain > 1.25:
            samples = array.array("h", (max(-32767, min(32767, int(x * gain))) for x in samples))
            peak = min(32767, int(peak * gain))

    if sys.byteorder != "little":
        samples.byteswap()
    return samples.tobytes(), out_channels, out_rate, int(peak), snr_db


def _write_wav_atomic(out_wav, out_channels, out_rate, pcm_bytes):
    tmp_path = out_wav + ".tmp." + str(os.getpid())
    try:
        with wave.open(tmp_path, "wb") as wf:
            wf.setnchannels(out_channels)
            wf.setsampwidth(2)
            wf.setframerate(out_rate)
            wf.writeframes(pcm_bytes)
        os.replace(tmp_path, out_wav)
    except BaseException:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
        except OSError:
            pass
        raise


def record_smartx_wav(device, out_wav, duration_sec=4.2, rate=24000, hw_channels=8, staged=False):
    asound = _load_asound()
    hw_rate = int(rate)
    hw_ch = max(1, int(hw_channels))
    # Only actual microphones. The second channel of 1MIC_1REF is speaker audio.
    out_channels = 2 if '2MIC_' in device and hw_ch >= 2 else 1
    max_dur = max(1.5, min(6.0, float(duration_sec)))
    use_early_vad = max_dur >= 2.8

    pcm = _open_alsa_capture(asound, device, hw_rate, hw_ch)
    try:
        if staged:
            print("ready", flush=True)
            if sys.stdin.readline() != "go\n":
                raise RuntimeError("cancelled")
        if asound.snd_pcm_start(pcm) < 0:
            raise RuntimeError("start")
        total_hw_frames = max(2400, int(max_dur * hw_rate))
        chunk_frames = max(480, int(hw_rate * 0.05))
        bytes_per_frame = hw_ch * 2
        buf = ctypes.create_string_buffer(chunk_frames * bytes_per_frame)

        collected = bytearray()
        frames_read = 0
        saw_nonzero = False
        zero_frames = 0
        max_zero_frames = int(hw_rate * 0.35)
        pending = bytearray()
        calib_dbs = []
        floor_db = -45.0
        voiced_chunks = 0
        post_quiet_chunks = 0
        t0 = time.monotonic()
        first_frame_deadline = t0 + 0.75
        hard_deadline = t0 + max_dur + 1.0

        while frames_read < total_hw_frames and not STOP_FLAG:
            now = time.monotonic()
            if frames_read == 0 and now > first_frame_deadline:
                raise RuntimeError(f"no audio frames within 0.75s on {device}")
            if now > hard_deadline:
                break

            want = min(chunk_frames, total_hw_frames - frames_read)
            got = asound.snd_pcm_readi(pcm, buf, want)
            if got == EAGAIN or got == 0:
                time.sleep(0.008)
                continue
            if got < 0:
                rec = asound.snd_pcm_recover(pcm, int(got), 1)
                if rec < 0:
                    err = asound.snd_strerror(int(got)).decode("utf-8", "replace")
                    raise RuntimeError(f"snd_pcm_readi({device}): {err} ({got})")
                asound.snd_pcm_start(pcm)
                time.sleep(0.008)
                continue

            raw = buf.raw[: got * bytes_per_frame]
            chunk_out, _ = _extract_pcm_and_ref_db(raw, got, hw_ch, out_channels)
            if not saw_nonzero:
                if any(b != 0 for b in chunk_out):
                    saw_nonzero = True
                else:
                    zero_frames += got
                    if zero_frames >= max_zero_frames:
                        raise RuntimeError(f"digital zero stream on {device}")
            collected.extend(chunk_out)
            frames_read += got

            if use_early_vad and chunk_out:
                # ALSA may deliver much less than 50 ms per nonblocking read.
                pending.extend(chunk_out)
                size = chunk_frames * out_channels * 2
                if len(pending) < size:
                    continue
                db, pk = _fast_chunk_db_and_peak(pending[:size], out_channels)
                del pending[:size]
                if len(calib_dbs) < 4:
                    if db > -85.0:
                        calib_dbs.append(db)
                        sc = sorted(calib_dbs)
                        floor_db = max(-65.0, min(-26.0, sc[len(sc) // 2]))
                else:
                    is_voiced = (db >= max(-47.0, floor_db + 6.0)) and (pk >= 120)
                    if is_voiced:
                        voiced_chunks += 1
                        post_quiet_chunks = 0
                    else:
                        if voiced_chunks < 4 and db > -85.0:
                            floor_db = max(-65.0, min(-26.0, floor_db * 0.88 + db * 0.12))
                        if voiced_chunks >= 5:
                            post_quiet_chunks += 1
                            if post_quiet_chunks >= 17 and frames_read >= int(hw_rate * 1.5):
                                break

        if not saw_nonzero or len(collected) < 1600:
            raise RuntimeError(f"silent/empty capture on {device}")

        boosted_bytes, final_ch, final_rate, final_peak, snr_db = _condition_and_boost_pcm(
            bytes(collected), out_channels, hw_rate
        )
        _write_wav_atomic(out_wav, final_ch, final_rate, boosted_bytes)
        return {
            "ok": True,
            "device": device,
            "frames": frames_read,
            "outChannels": final_ch,
            "sampleRate": final_rate,
            "peak": final_peak,
            "snrDb": snr_db,
        }
    finally:
        asound.snd_pcm_close(pcm)



if __name__=="__main__":
    record_smartx_wav(sys.argv[1], sys.argv[2], float(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]), "--staged" in sys.argv)
