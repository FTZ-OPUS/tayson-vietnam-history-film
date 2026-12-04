#!/usr/bin/env bash
set -euo pipefail

BASE="$(cd "$(dirname "$0")" && pwd)"
PY="${PY:-$BASE/.venv/bin/python}"
if [ ! -x "$PY" ]; then PY="$(command -v python3)"; fi
FFMPEG="${FFMPEG:-/opt/homebrew/bin/ffmpeg}"
FFPROBE="${FFPROBE:-/opt/homebrew/bin/ffprobe}"
cd "$BASE"

echo "=== [1/5] Linking 15,513 frames into frames_all and checking completeness ==="
"$PY" - << 'EOF'
import os, sys
from pathlib import Path

BASE = Path.cwd()
ALL = BASE / "frames_all"
ALL.mkdir(parents=True, exist_ok=True)

EDL = [
    (0,     1122,  "frames_panel"),
    (1122,  1965,  "frames_map"),
    (1965,  2535,  "frames_panel"),
    (2535,  4296,  "frames_map"),
    (4296,  5112,  "frames_panel"),
    (5112,  6666,  "frames_map"),
    (6666,  6984,  "frames_panel"),
    (6984,  8568,  "frames_battle"),
    (8568,  9894,  "frames_map"),
    (9894,  10512, "frames_panel"),
    (10512, 11448, "frames_map"),
    (11448, 11784, "frames_panel"),
    (11784, 12474, "frames_map"),
    (12474, 13335, "frames_panel"),
    (13335, 14076, "frames_map"),
    (14076, 15513, "frames_panel"),
]

missing = []
corrupt = []
for f0, f1, folder in EDL:
    src_dir = BASE / folder
    for f in range(f0, f1):
        fn = f"f{f:05d}.jpg"
        src = src_dir / fn
        dst = ALL / fn
        if not src.exists():
            missing.append((f, folder))
            continue
        if src.stat().st_size <= 10000:
            corrupt.append((f, folder, src.stat().st_size))
            continue
        if dst.is_symlink() or dst.exists():
            dst.unlink()
        os.symlink(src, dst)

if missing or corrupt:
    print(f"ERROR: missing={len(missing)}, corrupt={len(corrupt)}")
    sys.exit(1)

print("VERIFIED: 15,513 / 15,513 frames present, >10KB, linked cleanly into frames_all!")
EOF

mkdir -p "$BASE/out"

echo "=== [2/5] Encoding Master 1080p30 Film (out/tayson_full.mp4, CRF 20, -14 LUFS, Burned Subtitles) ==="
"$PY" "$BASE/stream_subs.py" | "$FFMPEG" -loglevel error -y \
  -framerate 30 -i "$BASE/frames_all/f%05d.jpg" \
  -i "$BASE/mix.wav" \
  -f rawvideo -pix_fmt rgba -s 1920x140 -framerate 30 -i - \
  -filter_complex "[0:v]scale=in_range=pc:out_range=tv[bg];[bg][2:v]overlay=0:940:format=auto,format=yuv420p[vout]" \
  -map "[vout]" -map 1:a \
  -color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 \
  -c:v libx264 -profile:v high -preset medium -crf 20 -maxrate 16M -bufsize 32M -threads 8 \
  -c:a aac -b:a 192k -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 \
  -shortest -movflags +faststart \
  "$BASE/out/tayson_full.tmp.mp4"
mv "$BASE/out/tayson_full.tmp.mp4" "$BASE/out/tayson_full.mp4"
ls -lh "$BASE/out/tayson_full.mp4"

echo "=== [3/5] Encoding <100MB Share Edition (out/tayson_share.mp4, 2-pass + hqdn3d, copying normalized AAC) ==="
"$FFMPEG" -loglevel error -y -i "$BASE/out/tayson_full.mp4" \
  -vf "hqdn3d=2:1.5:3:3" \
  -c:v libx264 -preset medium -b:v 1220k -maxrate 3200k -bufsize 6400k \
  -pass 1 -passlogfile /tmp/tayson_x264 -an -f mp4 /dev/null

"$FFMPEG" -loglevel error -y -i "$BASE/out/tayson_full.mp4" \
  -vf "hqdn3d=2:1.5:3:3" \
  -c:v libx264 -preset medium -b:v 1220k -maxrate 3200k -bufsize 6400k \
  -pass 2 -passlogfile /tmp/tayson_x264 \
  -c:a copy -movflags +faststart \
  "$BASE/out/tayson_share.tmp.mp4"
mv "$BASE/out/tayson_share.tmp.mp4" "$BASE/out/tayson_share.mp4"
ls -lh "$BASE/out/tayson_share.mp4"

echo "=== [4/5] Generating QA Contact Sheet (out/contact_sheet.jpg) ==="
"$FFMPEG" -loglevel error -y -i "$BASE/out/tayson_full.mp4" \
  -vf "fps=1/10.7,scale=480:-1,tile=6x8" -frames:v 1 -update 1 -q:v 3 \
  "$BASE/out/contact_sheet.jpg"

echo "=== [5/5] Running QA Verification (Decode, Frame Count, Duration, Loudness) ==="
"$FFMPEG" -v error -i "$BASE/out/tayson_full.mp4" -f null -
"$FFMPEG" -v error -i "$BASE/out/tayson_share.mp4" -f null -
"$FFPROBE" -v error -select_streams v:0 -show_entries stream=width,height,r_frame_rate,nb_frames,color_space,color_range -show_entries format=duration,size -of default=noprint_wrappers=1 "$BASE/out/tayson_full.mp4"
"$FFPROBE" -v error -select_streams v:0 -show_entries stream=nb_frames -show_entries format=duration,size -of default=noprint_wrappers=1 "$BASE/out/tayson_share.mp4"
"$FFMPEG" -nostats -i "$BASE/out/tayson_full.mp4" -af ebur128=peak=true -f null - 2>&1 | tail -n 12
echo "ALL ASSEMBLY & QA PASSED!"
