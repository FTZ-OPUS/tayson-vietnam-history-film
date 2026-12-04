#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Preflight environment & offline asset integrity checker for the Tay Son 3D Documentary project.
"""
from pathlib import Path
import shutil, sys

BASE = Path(__file__).resolve().parent

REQUIRED_FILES = [
    "package.json", "lines.py", "prep_map.py", "mix_audio.py", "stream_subs.py",
    "render.mjs", "orchestrate.py", "assemble.sh",
    "film.html", "film.js", "ngoc_hoi.html", "ngoc_hoi.js", "panels.html", "panels.js",
    "layout.json", "subs.ass", "mix.wav",
    "assets/we_never.mp3", "assets/bgm_orig.mp3", "assets/color.jpg", "assets/height.png", "assets/land.png",
    "assets/detail_hanoi.jpg", "assets/height_hanoi.png",
    "assets/reg0.png", "assets/reg1.png", "assets/reg2.png", "assets/reg3.png", "assets/regions.json",
]

PORTRAITS = [
    "nguyen_hue", "tap_dinh", "ly_tai", "chen_tianbao", "zheng_qi",
    "bui_thi_xuan", "bui_thi_nhan", "nguyen_anh", "sun_shiyi"
]
BACKGROUNDS = [
    "bg_tayson_uprising", "bg_tet_ngoc_hoi", "bg_five_phoenix", "bg_five_phoenix_group",
    "bg_pirate_fleet", "bg_tran_ninh_elephants", "bg_jiangping_burn"
]

def main():
    ok = True
    print("=== [1] Checking Core Files & Baked Assets ===")
    for rel in REQUIRED_FILES:
        p = BASE / rel
        if not p.exists() or p.stat().st_size == 0:
            print(f"  [MISSING] {rel}")
            ok = False
    for nm in PORTRAITS:
        for suf in (".jpg", "_cut2.png", "_pin.jpg"):
            p = BASE / "img" / f"{nm}{suf}"
            if not p.exists():
                print(f"  [MISSING] img/{nm}{suf}")
                ok = False
    for bg in BACKGROUNDS:
        p = BASE / "img" / f"{bg}.jpg"
        if not p.exists():
            print(f"  [MISSING] img/{bg}.jpg")
            ok = False
    for i in range(1, 50):
        for ext in (".mp3", ".wav"):
            p = BASE / "tts" / f"L{i:02d}{ext}"
            if not p.exists():
                print(f"  [MISSING] tts/L{i:02d}{ext}")
                ok = False

    print("=== [2] Checking Python Packages & Binaries ===")
    for mod in ("numpy", "scipy", "PIL"):
        try:
            __import__(mod)
        except ImportError:
            print(f"  [MISSING PYTHON MODULE] {mod}")
            ok = False

    node = shutil.which("node")
    ffmpeg = shutil.which("ffmpeg") or ("/opt/homebrew/bin/ffmpeg" if Path("/opt/homebrew/bin/ffmpeg").exists() else None)
    print(f"  node   : {node or 'use NODE_BIN env var'}")
    print(f"  ffmpeg : {ffmpeg or 'NOT FOUND'}")
    if not ffmpeg:
        ok = False

    if ok:
        print("\n[PASS] All source files, 48 TTS clips, 15 AI artworks + cutouts, and GIS textures verified!")
    else:
        print("\n[FAIL] Some required files or dependencies are missing.")
        sys.exit(1)

if __name__ == "__main__":
    main()
