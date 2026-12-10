"""Builds data.js from albums.txt.

Each line of albums.txt is one record:  Album — Artist — Song
The script looks each album up on Apple's public music search to get a
large cover, then finds the song for its 30-second preview and length.

Run from the project folder:
    python3 tools/build_data.py
"""
import json
import pathlib
import re
import time
import urllib.parse
import urllib.request

import hooks

ROOT = pathlib.Path(__file__).resolve().parent.parent
COUNTRY = "AU"

# Albums whose covers must never appear.
EXCLUDE_ALBUMS = [("Gracie Abrams", "Daughter from Hell")]


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "record-shelf/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def norm(s):
    s = s.lower().replace("’", "'").replace("&", "and")
    s = re.sub(r"\(.*?\)|\[.*?\]", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


ARTISTS = {}


def artist_albums(artist):
    if artist not in ARTISTS:
        q = urllib.parse.urlencode(
            {"term": artist, "entity": "musicArtist", "limit": 5, "country": COUNTRY}
        )
        hits = [a for a in get(f"https://itunes.apple.com/search?{q}")["results"]
                if norm(a["artistName"]) == norm(artist)] or \
               get(f"https://itunes.apple.com/search?{q}")["results"][:1]
        albums = []
        for h in hits[:2]:
            albums += get(
                f"https://itunes.apple.com/lookup?id={h['artistId']}&entity=album&limit=200&country={COUNTRY}"
            )["results"][1:]
        ARTISTS[artist] = albums
    return ARTISTS[artist]


def tracks_of(collection_id):
    res = get(f"https://itunes.apple.com/lookup?id={collection_id}&entity=song&country={COUNTRY}")
    return [t for t in res["results"][1:] if t.get("wrapperType") == "track"]


def pick_song(tracks, song):
    if not tracks:
        return None
    if song:
        want = norm(song)
        for t in tracks:
            if norm(t["trackName"]) == want:
                return t
        for t in tracks:
            if norm(t["trackName"]).startswith(want):
                return t
        return None
    return sorted(tracks, key=lambda t: (t.get("discNumber", 1), t.get("trackNumber", 0)))[0]


def find(album, artist, song):
    want = norm(album)
    cands = []
    for a in artist_albums(artist):
        name = norm(a.get("collectionName", ""))
        low = a.get("collectionName", "").lower()
        if name == want:
            s = 10
        elif name.startswith(want):
            s = 6
        else:
            continue
        for bad in ("version", "live", "karaoke", "instrumental", "single", "- ep", "remix"):
            if bad in low:
                s -= 4
        if "deluxe" in low or "edition" in low or "remaster" in low:
            s -= 1
        cands.append((s, a))
    cands.sort(key=lambda c: c[0], reverse=True)
    fallback = None
    for _, a in cands[:6]:
        t = pick_song(tracks_of(a["collectionId"]), song)
        time.sleep(0.15)
        if t:
            return a, t
        fallback = fallback or (a, None)
    return fallback or (None, None)


notes_later = []


def build(line):
    album, artist, song, start = (re.split(r"\s+—\s*", line) + ["", "", ""])[:4]
    if any(a.lower() == artist.lower() and ex.lower() in album.lower() for a, ex in EXCLUDE_ALBUMS):
        return None, f"left out on purpose: {album}"
    a, t = find(album, artist, song.strip())
    if not a:
        return None, f"album not found: {line}"
    if any(ex.lower() in a["collectionName"].lower() for _, ex in EXCLUDE_ALBUMS):
        return None, f"left out on purpose: {a['collectionName']}"
    if song.strip() and not t:
        t = pick_song(tracks_of(a["collectionId"]), "")
        notes_later.append(f"song not on {a['collectionName']}, using {t and t['trackName']}: {line}")
    return {
        "album": a["collectionName"],
        "artist": a["artistName"],
        "song": t["trackName"] if t else song,
        "art": a["artworkUrl100"].replace("100x100bb", "1000x1000bb"),
        "preview": t.get("previewUrl") if t else None,
        "ms": t.get("trackTimeMillis") if t else None,
        "start": float(start) if start.strip() else None,
    }, None


def main():
    final, albums, picks_only, notes = None, [], [], []
    for raw in (ROOT / "albums.txt").read_text().splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        is_final = line.startswith("FINAL:")
        # "PICKS:" records are only on the shelf in the ?picks version of the page.
        is_picks = line.startswith("PICKS:")
        rec, note = build(line.removeprefix("FINAL:").removeprefix("PICKS:").strip())
        if note:
            notes.append(note)
        if not rec:
            continue
        if is_final:
            final = rec
        elif is_picks:
            picks_only.append(rec)
        else:
            albums.append(rec)
        print(f"  {'FINAL ' if is_final else 'PICKS ' if is_picks else ''}{rec['album']} / {rec['song']}")

    print("Finding the catchiest part of each preview…")
    hooks.starts_for(albums + picks_only + ([final] if final else []))
    (ROOT / "data.js").write_text(
        "// Made by tools/build_data.py from albums.txt. Rerun the script instead of editing.\n"
        "window.SHELF_DATA = " + json.dumps({"albums": albums, "picksOnly": picks_only, "final": final}, indent=1, ensure_ascii=False) + ";\n"
    )
    print(f"{len(albums)} records on the shelf, {len(picks_only)} more in the ?picks version, final: {final and final['song']}")
    for n in notes + notes_later:
        print(" !", n)


if __name__ == "__main__":
    main()
