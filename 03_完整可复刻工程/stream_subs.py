#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Parse subs.ass, pre-render crisp 1920x140 RGBA subtitle strips (44px STHeiti Medium,
thick dark stroke + soft drop shadow, identical to 11月18日.mov aesthetic), and stream
all RGBA frames @ 30fps to stdout for zero-overhead FFmpeg overlay=0:940 compositing.
"""
from pathlib import Path
import json, re, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

BASE = Path(__file__).resolve().parent
W, H = 1920, 140
meta = json.loads((BASE / "layout.json").read_text(encoding="utf-8"))
TOTAL_FRAMES = int(round(float(meta["total_duration"]) * 30))

FONT_PATH = "/System/Library/Fonts/STHeiti Medium.ttc"
font = ImageFont.truetype(FONT_PATH, 44, index=0)

TIME_RE = re.compile(r"^Dialogue:\s*\d+,(\d+):(\d+):(\d+\.\d+),(\d+):(\d+):(\d+\.\d+),[^,]*,[^,]*,\d+,\d+,\d+,[^,]*,(.*)$")
FAD_RE = re.compile(r"\{\\fad\((\d+),(\d+)\)\}")

def parse_time(h, m, s):
    return int(h) * 3600.0 + int(m) * 60.0 + float(s)

def render_strip(text: str) -> np.ndarray:
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    bbox = sd.textbbox((0, 0), text, font=font, stroke_width=4)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = (W - tw) // 2 - bbox[0]
    y = 54 - th // 2 - bbox[1]
    sd.text((x + 2, y + 3), text, font=font, fill=(0, 0, 0, 210), stroke_width=5, stroke_fill=(0, 0, 0, 210))
    sh = sh.filter(ImageFilter.GaussianBlur(2.5))

    fg = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)
    fd.text((x, y), text, font=font, fill=(246, 246, 246, 255), stroke_width=4, stroke_fill=(14, 14, 16, 255))

    comp = Image.alpha_composite(sh, fg)
    return np.asarray(comp, dtype=np.uint8)

def main():
    events = []
    for line in (BASE / "subs.ass").read_text(encoding="utf-8").splitlines():
        m = TIME_RE.match(line.strip())
        if not m:
            continue
        t0 = parse_time(m.group(1), m.group(2), m.group(3))
        t1 = parse_time(m.group(4), m.group(5), m.group(6))
        raw_txt = m.group(7)
        fm = FAD_RE.search(raw_txt)
        fin = (int(fm.group(1)) / 1000.0) if fm else 0.08
        fout = (int(fm.group(2)) / 1000.0) if fm else 0.10
        clean_txt = re.sub(r"\{[^}]*\}", "", raw_txt).strip()
        if clean_txt:
            events.append((t0, t1, fin, fout, render_strip(clean_txt)))

    empty_bytes = bytes(W * H * 4)
    out = sys.stdout.buffer
    ev_idx = 0
    n_ev = len(events)

    for f in range(TOTAL_FRAMES):
        t = (f + 0.5) / 30.0
        while ev_idx < n_ev and events[ev_idx][1] <= t:
            ev_idx += 1
        if ev_idx < n_ev and events[ev_idx][0] <= t < events[ev_idx][1]:
            t0, t1, fin, fout, arr = events[ev_idx]
            a_in = min(1.0, (t - t0) / max(0.01, fin)) if fin > 0 else 1.0
            a_out = min(1.0, (t1 - t) / max(0.01, fout)) if fout > 0 else 1.0
            alpha = max(0.0, min(1.0, min(a_in, a_out)))
            if alpha >= 0.995:
                out.write(arr.tobytes())
            elif alpha <= 0.005:
                out.write(empty_bytes)
            else:
                frame = arr.copy()
                frame[..., 3] = (frame[..., 3].astype(np.float32) * alpha).astype(np.uint8)
                out.write(frame.tobytes())
        else:
            out.write(empty_bytes)
    out.flush()

if __name__ == "__main__":
    main()
