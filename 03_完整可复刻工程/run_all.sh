#!/usr/bin/env bash
set -euo pipefail

# One-click full reproduction pipeline for the Tay Son Dynasty 3D Documentary.
# All pre-synthesized TTS (tts/), AI portraits/cutouts (img/), and GIS DEM tiles (data/)
# are included offline so you can reproduce the entire film without external API keys.

BASE="$(cd "$(dirname "$0")" && pwd)"
cd "$BASE"

PY="${PY:-python3}"
if [ -x "$BASE/.venv/bin/python" ]; then PY="$BASE/.venv/bin/python"; fi

if [ ! -d "$BASE/node_modules/three" ]; then
  echo "Installing Node dependencies (three, puppeteer-core)..."
  npm install
fi

echo "[Step 1/4] Verifying environment & assets..."
"$PY" check_env.py

echo "[Step 2/4] Baking 3D relief & tactical maps (or keeping existing baked maps)..."
"$PY" prep_map.py

echo "[Step 3/4] Mixing 48kHz master soundtrack & <=17-char ASS subtitles..."
"$PY" mix_audio.py

echo "[Step 4/4] Rendering 15,423 frames across 4 GPU workers & assembling MP4 deliverables..."
"$PY" orchestrate.py
bash assemble.sh
