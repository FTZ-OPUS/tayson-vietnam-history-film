#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Resumable 4-worker parallel Chrome frame scheduler with PID guard and live PROGRESS.md updates.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import os, shutil, subprocess, sys, time

BASE = Path(__file__).resolve().parent
NODE = os.environ.get("NODE_BIN") or shutil.which("node") or "node"
PID_FILE = Path("/tmp/tayson_orch.pid")

EDL = [
    ("panels.html",   "frames_panel",   0,     1122),
    ("film.html",     "frames_map",     1122,  1965),
    ("panels.html",   "frames_panel",   1965,  2535),
    ("film.html",     "frames_map",     2535,  4296),
    ("panels.html",   "frames_panel",   4296,  5112),
    ("film.html",     "frames_map",     5112,  6666),
    ("panels.html",   "frames_panel",   6666,  6984),
    ("ngoc_hoi.html", "frames_battle",  6984,  8568),
    ("film.html",     "frames_map",     8568,  9894),
    ("panels.html",   "frames_panel",   9894,  10512),
    ("film.html",     "frames_map",     10512, 11448),
    ("panels.html",   "frames_panel",   11448, 11784),
    ("film.html",     "frames_map",     11784, 12474),
    ("panels.html",   "frames_panel",   12474, 13335),
    ("film.html",     "frames_map",     13335, 14076),
    ("panels.html",   "frames_panel",   14076, 15513),
]

TOTAL_FRAMES = 15513
CHUNK = 450
WORKERS = 4

def count_done():
    c = 0
    for _, folder, f0, f1 in EDL:
        d = BASE / folder
        for f in range(f0, f1):
            p = d / f"f{f:05d}.jpg"
            if p.exists() and p.stat().st_size > 10000:
                c += 1
    return c

def write_progress(t_start, status="RUNNING"):
    done = count_done()
    elapsed = max(0.1, time.time() - t_start)
    pct = done / TOTAL_FRAMES * 100.0
    txt = (
        f"# 西山朝纪录片渲染进度 (PROGRESS)\n\n"
        f"- 状态: **{status}**\n"
        f"- 已完成帧数: **{done} / {TOTAL_FRAMES}** (`{pct:.1f}%`)\n"
        f"- 已用时间: `{elapsed:.0f}s`\n"
        f"- 更新时间: `{time.strftime('%Y-%m-%d %H:%M:%S')}`\n"
    )
    (BASE / "PROGRESS.md").write_text(txt, encoding="utf-8")
    return done

def run_job(job):
    page, folder, s, e = job
    env = os.environ.copy()
    env["ROOT"] = str(BASE)
    env["PAGE"] = page
    p = subprocess.run(
        [NODE, str(BASE / "render.mjs"), str(s), str(e), str(BASE / folder), "1"],
        cwd=str(BASE),
        env=env,
        capture_output=True,
        text=True
    )
    if p.returncode != 0:
        raise RuntimeError(f"Job {page} {s}..{e} failed:\n{p.stderr}\n{p.stdout}")
    return f"{page} [{s}..{e}) OK"

def main():
    if PID_FILE.exists():
        try:
            old_pid = int(PID_FILE.read_text().strip())
            os.kill(old_pid, 0)
            print(f"Another orchestrate.py is already running (PID {old_pid}). Exiting.")
            sys.exit(0)
        except Exception:
            pass
    PID_FILE.write_text(str(os.getpid()))

    jobs = []
    for page, folder, f0, f1 in EDL:
        for s in range(f0, f1, CHUNK):
            e = min(f1, s + CHUNK)
            jobs.append((page, folder, s, e))

    t0 = time.time()
    init_done = write_progress(t0, "STARTING")
    print(f"Starting {len(jobs)} render jobs across {WORKERS} Chrome workers (already done: {init_done}/{TOTAL_FRAMES})...", flush=True)

    try:
        with ThreadPoolExecutor(max_workers=WORKERS) as pool:
            futs = {pool.submit(run_job, j): j for j in jobs}
            for idx, fut in enumerate(as_completed(futs), 1):
                msg = fut.result()
                done = write_progress(t0, "RENDERING")
                pct = done / TOTAL_FRAMES * 100.0
                print(f"[{idx}/{len(jobs)}] {msg} -> Total {done}/{TOTAL_FRAMES} ({pct:.1f}%)", flush=True)
        final_done = write_progress(t0, "COMPLETE")
        print(f"ALL DONE: {final_done}/{TOTAL_FRAMES} frames rendered in {time.time() - t0:.1f}s!", flush=True)
    finally:
        PID_FILE.unlink(missing_ok=True)

if __name__ == "__main__":
    main()
