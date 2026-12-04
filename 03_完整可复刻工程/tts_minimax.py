#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import json, os, ssl, subprocess, sys, time, urllib.request
from lines import LINES, VOICE_ID

BASE = os.path.dirname(os.path.abspath(__file__))
TTS_DIR = os.path.join(BASE, "tts")
os.makedirs(TTS_DIR, exist_ok=True)

MAGPIE_SSH = os.environ.get("MAGPIE_SSH", "user@your-mcp-server")
MAGPIE_URL = os.environ.get("MAGPIE_URL", "http://127.0.0.1:3425/mcp/magpie/tools")
MAGPIE_KEY = os.environ.get("MAGPIE_KEY", "")
FFMPEG = os.environ.get("FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("FFPROBE", "ffprobe")

def mcp_call(tool_name, arguments, retries=3):
    payload = json.dumps({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool_name, "arguments": arguments}
    }, ensure_ascii=False)
    for attempt in range(retries):
        try:
            p = subprocess.run(
                [
                    "ssh", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=no",
                    "-o", "ConnectTimeout=10", MAGPIE_SSH,
                    f"curl -sS -m 120 {MAGPIE_URL} "
                    f"-H 'Authorization: Bearer {MAGPIE_KEY}' "
                    f"-H 'Content-Type: application/json' "
                    f"-H 'Accept: application/json' -d @-"
                ],
                input=payload.encode("utf-8"),
                capture_output=True,
                timeout=140,
            )
            if p.returncode != 0:
                raise RuntimeError(p.stderr.decode("utf-8", "ignore"))
            outer = json.loads(p.stdout.decode("utf-8"))
            if "error" in outer:
                raise RuntimeError(str(outer["error"]))
            txt = outer["result"]["content"][0]["text"]
            return json.loads(txt)
        except Exception as e:
            print(f"[WARN] mcp_call {tool_name} attempt {attempt+1} failed: {e}", flush=True)
            time.sleep(2.5 * (attempt + 1))
    raise RuntimeError(f"mcp_call {tool_name} failed after {retries} attempts")

def download_file(url, dest):
    ctx = ssl._create_unverified_context()
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60, context=ctx) as resp:
        data = resp.read()
    tmp = dest + ".tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, dest)

def main():
    todo = []
    for lid, anchor, act, emo, spd, text in LINES:
        mp3 = os.path.join(TTS_DIR, f"{lid}.mp3")
        if not (os.path.exists(mp3) and os.path.getsize(mp3) > 2048):
            todo.append((lid, anchor, act, emo, spd, text))

    print(f"Total lines: {len(LINES)}, need TTS: {len(todo)}", flush=True)
    BATCH = 8
    for i in range(0, len(todo), BATCH):
        chunk = todo[i:i+BATCH]
        reqs = []
        for lid, anchor, act, emo, spd, text in chunk:
            reqs.append({
                "text": text,
                "voice_id": VOICE_ID,
                "emotion": emo,
                "speed": spd,
                "pitch": 0,
                "output_file": lid
            })
        print(f"Synthesizing batch {i//BATCH + 1}: {[x[0] for x in chunk]} ...", flush=True)
        res = mcp_call("minimax_batch_text_to_audio", {"requests": reqs})
        by_name = {}
        for item in res.get("success_items", []):
            fn = item.get("file_name", "")
            base = os.path.splitext(fn)[0]
            by_name[base] = str(item["node_id"])
        for lid, anchor, act, emo, spd, text in chunk:
            nid = by_name.get(lid)
            if not nid:
                print(f"[RETRY SINGLE] {lid}", flush=True)
                single = mcp_call("minimax_synthesize_speech", {
                    "text": text, "voice_id": VOICE_ID, "emotion": emo,
                    "speed": spd, "pitch": 0, "output_file": lid
                })
                nid = str(single["node_id"])
            uinfo = mcp_call("minimax_get_asset_url", {"node_id": nid})
            url = uinfo["download_url"]
            mp3 = os.path.join(TTS_DIR, f"{lid}.mp3")
            download_file(url, mp3)
            print(f"  saved {lid}.mp3 ({os.path.getsize(mp3)} bytes)", flush=True)

    # Trim silence & compute layout
    layout = []
    prev_end = 0.0
    for lid, anchor, act, emo, spd, text in LINES:
        mp3 = os.path.join(TTS_DIR, f"{lid}.mp3")
        wav = os.path.join(TTS_DIR, f"{lid}.wav")
        subprocess.run([
            FFMPEG, "-loglevel", "error", "-y", "-i", mp3,
            "-af", "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse",
            "-ar", "48000", "-ac", "1", wav
        ], check=True)
        dur = float(subprocess.check_output([
            FFPROBE, "-v", "error", "-show_entries", "format=duration",
            "-of", "csv=p=0", wav
        ]).decode().strip())

        gap = 0.36
        if lid == "L28":
            # Dramatic 2.2s battle-hush before wooden shields open & war elephants charge!
            gap = 2.20
        elif lid == "L43":
            # Somber 2.3s tragic heartbeat silence before Bui Thi Xuan's martyrdom!
            gap = 2.30
        elif lid in ("L05", "L14", "L20", "L31", "L37", "L44"):
            # Act transition breathing room
            gap = 1.15

        start = max(anchor, round(prev_end + gap, 3))
        shift = round(start - anchor, 3)
        print(f"{lid} [{act}] start={start:7.2f}s (anchor={anchor:6.2f}, shift={shift:+5.2f}) dur={dur:5.2f}s | {text[:24]}...", flush=True)
        layout.append([lid, round(start, 3), round(dur, 3), text, act])
        prev_end = start + dur

    total_dur = round(prev_end + 8.5, 1)  # 8.5s epilogue end card hold
    out_obj = {"total_duration": total_dur, "lines": layout}
    with open(os.path.join(BASE, "layout.json"), "w", encoding="utf-8") as f:
        json.dump(out_obj, f, ensure_ascii=False, indent=2)
    print(f"\nDONE! layout.json written. Total film duration = {total_dur}s ({int(round(total_dur*30))} frames)", flush=True)

if __name__ == "__main__":
    main()
