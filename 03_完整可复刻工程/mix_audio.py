#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Build the master 48kHz stereo soundtrack (mix.wav) using `assets/we_never.mp3`
seamlessly looped at phrase-aligned boundaries via equal-power crossfade,
subtle cinematic impact/heartbeat accents, sidechain voiceover ducking,
and QA-compliant single-line <=17-char ASS subtitles (subs.ass).
"""
import json, math, os, re, subprocess
from pathlib import Path
import numpy as np
from scipy import signal
from scipy.io import wavfile
from scipy.ndimage import maximum_filter1d

BASE = Path(__file__).resolve().parent
FFMPEG = os.environ.get("FFMPEG", "/opt/homebrew/bin/ffmpeg")
SR = 48000

def load_stereo_48k(path: Path) -> np.ndarray:
    p = subprocess.run([
        FFMPEG, "-v", "error", "-i", str(path),
        "-ac", "2", "-ar", str(SR), "-f", "f32le", "-"
    ], capture_output=True, check=True)
    arr = np.frombuffer(p.stdout, dtype=np.float32).reshape(-1, 2)
    return arr.copy()

def load_mono_48k(path: Path) -> np.ndarray:
    sr, w = wavfile.read(str(path))
    assert sr == SR
    if w.dtype == np.int16:
        return w.astype(np.float32) / 32768.0
    return w.astype(np.float32)

def boom_sfx(dur=1.6, f0=86.0, f1=24.0):
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    ph = 2.0 * np.pi * (f1 * t + (f0 - f1) * 0.22 * (1.0 - np.exp(-t / 0.22)))
    sub = np.sin(ph) * np.exp(-t / 0.52)
    rng = np.random.default_rng(42)
    nz = rng.standard_normal(n).astype(np.float32)
    b, a = signal.butter(2, 180.0 / (SR / 2), btype="low")
    rumble = signal.lfilter(b, a, nz) * np.exp(-t / 0.35) * 0.55
    w = np.tanh((sub + rumble) * 1.6) * 0.42
    return np.stack([w, w * 0.96], axis=-1)

def whoosh_sfx(dur=0.65):
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    rng = np.random.default_rng(77)
    nz = rng.standard_normal(n).astype(np.float32)
    b, a = signal.butter(2, [220.0 / (SR / 2), 2400.0 / (SR / 2)], btype="band")
    flt = signal.lfilter(b, a, nz)
    env = np.sin(np.pi * (t / dur)) ** 2.2
    pan = np.linspace(0.25, 0.75, n, dtype=np.float32)
    w = flt * env * 0.22
    return np.stack([w * (1.0 - pan + 0.35), w * (pan + 0.35)], axis=-1)

def heartbeat_sfx():
    dur = 0.75
    n = int(SR * dur)
    t = np.arange(n, dtype=np.float32) / SR
    def thump(t0, amp, f_start):
        dt = np.maximum(0.0, t - t0)
        mask = (t >= t0).astype(np.float32)
        ph = 2.0 * np.pi * (30.0 * dt + (f_start - 30.0) * 0.08 * (1.0 - np.exp(-dt / 0.08)))
        return mask * amp * np.sin(ph) * np.exp(-dt / 0.11)
    w = thump(0.0, 0.65, 68.0) + thump(0.24, 0.45, 56.0)
    b, a = signal.butter(2, 150.0 / (SR / 2), btype="low")
    w = signal.lfilter(b, a, w).astype(np.float32)
    return np.stack([w, w], axis=-1)

def add_at(buf: np.ndarray, clip: np.ndarray, t_sec: float, gain: float = 1.0):
    i0 = int(round(t_sec * SR))
    if i0 >= len(buf) or i0 + len(clip) <= 0:
        return
    s0 = max(0, -i0)
    d0 = max(0, i0)
    ln = min(len(clip) - s0, len(buf) - d0)
    if ln > 0:
        buf[d0:d0 + ln] += clip[s0:s0 + ln] * gain

def extend_we_never_loop(bgm: np.ndarray, target_len: int) -> np.ndarray:
    """
    RMS-normalize `we_never.mp3` (originally RMS~0.114 -> ~0.295) and loop cleanly
    at its highest-correlation phrase match (t=59.0s -> t=2.0s, corr=0.697) using
    3.0s equal-power crossfades, avoiding the quiet 64..77s tail until final fadeout.
    """
    body_rms = float(np.sqrt(np.mean(bgm[:int(62.0 * SR)] ** 2)))
    if body_rms > 1e-6:
        bgm = np.tanh((bgm * (0.295 / body_rms)) * 0.92) / 0.92

    music = np.zeros((target_len, 2), dtype=np.float32)
    xfade = int(3.0 * SR)
    first_end = min(int(62.0 * SR), len(bgm))
    take0 = min(first_end, target_len)
    music[:take0] = bgm[:take0]
    cursor = take0

    loop_start = int(2.0 * SR)
    loop_end = min(int(62.0 * SR), len(bgm))
    loop_body = bgm[loop_start:loop_end]

    alpha = np.linspace(0.0, 1.0, xfade, dtype=np.float32)[:, None]
    w_out = np.cos(alpha * math.pi * 0.5)
    w_in = np.sin(alpha * math.pi * 0.5)

    while cursor < target_len:
        pos = cursor - xfade
        rem = target_len - pos
        seg = loop_body[:min(len(loop_body), rem)].copy()
        xf = min(xfade, len(seg))
        music[pos:pos + xf] = music[pos:pos + xf] * w_out[:xf] + seg[:xf] * w_in[:xf]
        if len(seg) > xf:
            music[pos + xf:pos + len(seg)] = seg[xf:]
        cursor = pos + len(seg)
    return music

PUNCT_SPLIT = re.compile(r"[。！？；：]")
SUB_SPLIT = re.compile(r"[，、]")

def clean_display(s: str) -> str:
    s = re.sub(r"[，。！？；：、“”‘’]", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s

def split_chunks_17(text: str, maxc: int = 17) -> list[str]:
    raw_sents = [s.strip() for s in PUNCT_SPLIT.split(text) if s.strip()]
    pieces = []
    for sent in raw_sents:
        subs = [x.strip() for x in SUB_SPLIT.split(sent) if x.strip()]
        cur = ""
        for sub in subs:
            while len(sub) > maxc:
                cut = maxc
                for k in range(maxc - 1, 6, -1):
                    if sub[k] in "的了在把被向与和却只从到为更连":
                        cut = k + 1
                        break
                if cur:
                    pieces.append(cur)
                    cur = ""
                pieces.append(sub[:cut])
                sub = sub[cut:]
            cand = (cur + " " + sub).strip() if cur else sub
            if len(cand) <= maxc:
                cur = cand
            else:
                if cur:
                    pieces.append(cur)
                cur = sub
        if cur:
            pieces.append(cur)

    merged = []
    for p in pieces:
        p = clean_display(p)
        if not p:
            continue
        if merged and len(p) <= 3 and len(merged[-1]) + 1 + len(p) <= maxc:
            merged[-1] = merged[-1] + " " + p
        else:
            merged.append(p)
    final = []
    for m in merged:
        while len(m) > maxc:
            final.append(m[:maxc].strip())
            m = m[maxc:].strip()
        if m:
            final.append(m)
    return final

def fmt_ass_time(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = sec % 60
    return f"{h}:{m:02d}:{s:05.2f}"

def main():
    meta = json.loads((BASE / "layout.json").read_text(encoding="utf-8"))
    total_dur = float(meta["total_duration"])
    lines = meta["lines"]
    N = int(round(total_dur * SR))

    print(f"Building {total_dur}s soundtrack with we_never.mp3 ({N} samples @ 48kHz)...", flush=True)
    bgm = load_stereo_48k(BASE / "assets" / "we_never.mp3")
    music = extend_we_never_loop(bgm, N)

    fi = int(1.2 * SR)
    fo = int(5.0 * SR)
    music[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)[:, None]
    music[-fo:] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)[:, None]

    # Dramatic theater hushes at L28 (Ngoc Hoi elephant charge) and L43 (Bui Thi Xuan martyrdom)
    t_axis = np.arange(N, dtype=np.float32) / SR
    sig = lambda z: 1.0 / (1.0 + np.exp(np.clip(z, -40.0, 40.0)))
    hush1 = 1.0 - 0.86 * sig(-(t_axis - 260.6) * 8.0) * sig((t_axis - 263.0) * 7.0)
    hush2 = 1.0 - 0.88 * sig(-(t_axis - 428.7) * 8.0) * sig((t_axis - 431.2) * 7.0)
    music *= (hush1 * hush2)[:, None]

    sfx = np.zeros((N, 2), dtype=np.float32)
    bm = boom_sfx()
    wh = whoosh_sfx()
    hb = heartbeat_sfx()

    for ts, g in [
        (0.6,   0.48),  # Prologue Jiangping fire
        (47.2,  0.55),  # 1771 Tay Son uprising
        (65.8,  0.58),  # Tap Dinh & Ly Tai VS panel
        (125.5, 0.55),  # 1786 Unification sweep
        (143.8, 0.55),  # Five Phoenixes of Tay Son 5-woman group entrance!
        (201.8, 0.65),  # Nguyen Hue crowned Emperor Quang Trung
        (222.5, 0.65),  # Nghe An Tet oath
        (244.0, 0.62),  # Ngoc Hoi dawn artillery
        (262.9, 0.76),  # War elephants smash Ngoc Hoi & Dong Da!
        (340.5, 0.58),  # Chen Tianbao & Zheng Qi Pirate Empire
        (381.8, 0.68),  # Zheng Qi 200 warships rescue -> Grand Marshal!
        (393.0, 0.66),  # Battle of Nhat Le & Tran Ninh
        (431.1, 0.60),  # Bui Thi Xuan martyrdom
        (459.3, 0.70),  # September 1802 assault on Jiangping base!
        (482.5, 0.64),  # Red Flag Fleet Second Golden Age!
    ]:
        add_at(sfx, wh, max(0.0, ts - 0.25), g * 0.8)
        add_at(sfx, bm, ts, g)

    for thb in (260.95, 261.85, 429.05, 429.95, 430.78):
        add_at(sfx, hb, thb, 1.05)

    narr = np.zeros(N, dtype=np.float32)
    for lid, start, dur, text, act in lines:
        w = load_mono_48k(BASE / "tts" / f"{lid}.wav")
        i0 = int(round(start * SR))
        ln = min(len(w), N - i0)
        if ln > 0:
            mf = min(int(0.015 * SR), ln // 4)
            w_c = w[:ln].copy()
            w_c[:mf] *= np.linspace(0.0, 1.0, mf, dtype=np.float32)
            w_c[-mf:] *= np.linspace(1.0, 0.0, mf, dtype=np.float32)
            narr[i0:i0 + ln] += w_c

    rng = np.random.default_rng(101)
    ir_len = int(0.9 * SR)
    ir_t = np.arange(ir_len, dtype=np.float32) / SR
    ir = rng.standard_normal(ir_len).astype(np.float32) * np.exp(-ir_t / 0.16)
    b_ir, a_ir = signal.butter(2, 3600.0 / (SR / 2), btype="low")
    ir = signal.lfilter(b_ir, a_ir, ir)
    ir /= (np.linalg.norm(ir) + 1e-9)
    narr_wet = signal.fftconvolve(narr, ir)[:N]
    narr = narr * 0.94 + narr_wet * 0.055
    narr /= (np.max(np.abs(narr)) + 1e-9)
    narr *= 0.88

    b_env1, a_env1 = signal.butter(2, 6.0 / (SR / 2), btype="low")
    env = signal.lfilter(b_env1, a_env1, np.abs(narr))
    env = np.clip(env / 0.045, 0.0, 1.0)
    env = maximum_filter1d(env, size=int(0.28 * SR))
    b_env2, a_env2 = signal.butter(2, 2.6 / (SR / 2), btype="low")
    env = np.clip(signal.lfilter(b_env2, a_env2, env), 0.0, 1.0)

    duck = 1.0 - 0.66 * env
    out = music * (duck[:, None] * 0.68) + sfx * 0.72 + narr[:, None] * 1.0
    peak = float(np.max(np.abs(out)))
    if peak > 0:
        out = out / peak * 0.92

    wav_int16 = np.clip(out * 32767.0, -32768, 32767).astype(np.int16)
    wavfile.write(str(BASE / "mix.wav"), SR, wav_int16)
    print(f"Saved mix.wav ({total_dur}s, peak={np.max(np.abs(out)):.3f})", flush=True)

    ass_header = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,PingFang SC,44,&H00F6F6F6,&H000000FF,&H000E0E0E,&H8C000000,-1,0,0,0,100,100,2.2,0,1,3.2,1.6,2,80,80,36,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    ev_lines = []
    max_len_seen = 0
    for lid, start, dur, text, act in lines:
        cks = split_chunks_17(text, maxc=17)
        tot_chars = sum(max(1, len(c.replace(" ", ""))) for c in cks)
        cur_t = start
        for idx, ck in enumerate(cks):
            max_len_seen = max(max_len_seen, len(ck))
            w_char = max(1, len(ck.replace(" ", "")))
            seg_d = dur * (w_char / tot_chars)
            t0 = cur_t
            t1 = cur_t + seg_d + (0.26 if idx == len(cks) - 1 else 0.0)
            cur_t += seg_d
            fad = r"{\fad(110,140)}" if len(cks) == 1 else (
                r"{\fad(110,40)}" if idx == 0 else (r"{\fad(50,140)}" if idx == len(cks) - 1 else r"{\fad(50,40)}")
            )
            ev_lines.append(f"Dialogue: 0,{fmt_ass_time(t0)},{fmt_ass_time(t1)},Sub,,0,0,0,,{fad}{ck}")

    (BASE / "subs.ass").write_text(ass_header + "\n".join(ev_lines) + "\n", encoding="utf-8")
    print(f"Saved subs.ass ({len(ev_lines)} subtitle entries, max single-line length = {max_len_seen} <= 17).", flush=True)

if __name__ == "__main__":
    main()
