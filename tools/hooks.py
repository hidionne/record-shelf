"""Finds where the big part of each 30-second preview starts (usually the chorus).

Apple only gives 30 seconds of each song. This listens to that clip, finds the
loudest, fullest 10-second stretch, then backs up to the nearest quiet moment
just before it, so playback starts at the top of a phrase instead of mid-word.

Results are cached in tools/hooks.json (delete an entry to recompute it).
To force a start time for a song, add it as a fourth field in albums.txt:
    Angel — Lizzy McAlpine — Over country — 8.5
"""
import array
import json
import math
import pathlib
import subprocess
import tempfile
import urllib.request
import wave

CACHE = pathlib.Path(__file__).resolve().parent / "hooks.json"
RATE = 11025
HOP = 0.1          # seconds per loudness step
WINDOW = 10.0      # length of the stretch we look for
MAX_START = 18.0   # leave at least ~12 s to play


def loudness(url):
    with tempfile.TemporaryDirectory() as tmp:
        src = pathlib.Path(tmp) / "clip.m4a"
        dst = pathlib.Path(tmp) / "clip.wav"
        req = urllib.request.Request(url, headers={"User-Agent": "record-shelf/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            src.write_bytes(r.read())
        subprocess.run(
            ["afconvert", "-f", "WAVE", "-d", f"LEI16@{RATE}", "-c", "1", str(src), str(dst)],
            check=True, capture_output=True,
        )
        with wave.open(str(dst)) as w:
            samples = array.array("h", w.readframes(w.getnframes()))
    step = int(RATE * HOP)
    out = []
    for i in range(0, len(samples) - step, step):
        chunk = samples[i : i + step]
        out.append(math.sqrt(sum(s * s for s in chunk) / len(chunk)))
    return out


def find_start(url):
    rms = loudness(url)
    n = int(WINDOW / HOP)
    if len(rms) <= n:
        return 0.0
    # Loudness of every 10-second stretch, then the earliest one that's nearly
    # as big as the biggest: that's where the chorus comes in.
    totals = []
    total = sum(rms[:n])
    for i in range(0, min(len(rms) - n, int(MAX_START / HOP)) + 1):
        if i:
            total += rms[i + n - 1] - rms[i - 1]
        totals.append(total)
    top = max(totals)
    best_i = next(i for i, t in enumerate(totals) if t >= top * 0.93)
    # Back up to the quietest moment in the 2 seconds before it: the start of the phrase.
    lo = max(0, best_i - int(2.0 / HOP))
    dip = min(range(lo, best_i + 1), key=lambda i: rms[i])
    return round(dip * HOP, 1)


def starts_for(records):
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    for r in records:
        url = r.get("preview")
        if not url:
            continue
        if r.get("start") is not None:
            continue  # set by hand in albums.txt
        if url not in cache:
            try:
                cache[url] = find_start(url)
            except Exception as e:  # keep going if one clip fails
                print(f"  could not analyse {r['song']}: {e}")
                cache[url] = 0.0
        r["start"] = cache[url]
    CACHE.write_text(json.dumps(cache, indent=1))
