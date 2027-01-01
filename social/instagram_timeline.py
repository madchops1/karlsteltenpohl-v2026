"""Instagram posts for the site's 3D timeline.

  .venv/bin/python instagram_timeline.py                  # rebuild from what is cached
  .venv/bin/python instagram_timeline.py --api            # + pull @robotandpuppy from the Graph API
  .venv/bin/python instagram_timeline.py --grid posts.json  # + merge posts read off a profile grid

Writes, for the site:
  src/data/instagram.json                     the posts, oldest first (src/timeline.js draws them)
  public/images/instagram/<account>/<id>.jpg  each picture, at most 1080 px
  public/images/instagram/atlas.jpg           every post as a 96 px tile, for the 3D view
  public/videos/instagram/<id>.mp4            a post's video, when out/instagram/<account>/<id>.mp4 exists

Everything fetched is kept in out/instagram/ (git-ignored): manifest.json and the originals, so a
rebuild needs no network. Instagram's picture URLs expire within days; the cache does not.

Sources:
  --api   accounts the token in secrets/instagram.json can read (professional accounts linked to the app)
  --grid  a JSON list of {account, code, kind: "p"|"reel", alt, img, ts} for accounts it cannot.
          A reel arrives as its cover only: save its video as out/instagram/<account>/<code>.mp4
          and rebuild to make it playable.
"""
import argparse
import datetime as dt
import json
import re
import subprocess
from pathlib import Path

import httpx
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent
SITE = ROOT.parent
CACHE = ROOT / "out" / "instagram"
MANIFEST = CACHE / "manifest.json"
GRAPH = "https://graph.facebook.com/v23.0"
API_ACCOUNTS = {"robotandpuppy": "17841400059750008"}
TILE = 96
COLS = 21
MAX_SIDE = 1080
AUTO_ALT = re.compile(r"^Photo (?:shared )?by .{1,80}? on [A-Z][a-z]+ \d{1,2}, \d{4}\.?.*$", re.S)


def load():
    return json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {}


def save(posts):
    CACHE.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps(posts, indent=1, ensure_ascii=False) + "\n")


def fetch(url, dest):
    if dest.exists() and dest.stat().st_size:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    try:
        r = httpx.get(url, timeout=60, follow_redirects=True)
        r.raise_for_status()
    except httpx.HTTPError as e:
        print(f"  could not fetch {dest.name}: {e}")
        return False
    dest.write_bytes(r.content)
    return True


def from_api(posts):
    tok = json.loads((ROOT / "secrets" / "instagram.json").read_text())["access_token"].strip()
    for account, uid in API_ACCOUNTS.items():
        url = f"{GRAPH}/{uid}/media"
        params = {"fields": "id,caption,media_type,media_url,permalink,thumbnail_url,timestamp,"
                            "children{media_type,media_url,thumbnail_url}", "limit": 50, "access_token": tok}
        n = 0
        while url:
            d = httpx.get(url, params=params, timeout=60).json()
            if "error" in d:
                raise SystemExit(f"Graph API: {d['error'].get('message')}")
            for m in d["data"]:
                code = m["permalink"].rstrip("/").rsplit("/", 1)[-1]
                parts = m.get("children", {}).get("data") or [m]
                media = []
                for k, c in enumerate(parts):
                    video = c["media_type"] == "VIDEO"
                    name = code if k == 0 else f"{code}-{k + 1}"
                    pic = c.get("thumbnail_url") if video else c.get("media_url")
                    if not pic or not fetch(pic, CACHE / account / f"{name}.jpg"):
                        continue
                    if video and c.get("media_url"):
                        fetch(c["media_url"], CACHE / account / f"{name}.mp4")
                    media.append(name)
                if not media:
                    continue
                posts[code] = {"account": account, "date": m["timestamp"][:10], "caption": m.get("caption") or "",
                               "url": m["permalink"], "media": media}
                n += 1
            url, params = d.get("paging", {}).get("next"), None
        print(f"@{account}: {n} posts from the API")


def from_grid(posts, path):
    n = 0
    for g in json.loads(Path(path).read_text()):
        code, account = g["code"], g["account"]
        if account in API_ACCOUNTS:
            continue
        if not fetch(g["img"], CACHE / account / f"{code}.jpg"):
            continue
        alt = (g.get("alt") or "").strip()
        old = posts.get(code, {})
        posts[code] = {"account": account,
                       "date": dt.datetime.fromtimestamp(g["ts"], dt.timezone.utc).strftime("%Y-%m-%d"),
                       "caption": old.get("caption") or ("" if AUTO_ALT.match(alt) else alt),
                       "url": f"https://www.instagram.com/{'reel' if g['kind'] == 'reel' else 'p'}/{code}/",
                       "media": old.get("media") or [code], "reel": g["kind"] == "reel"}
        n += 1
    print(f"{n} posts from {path}")


def web_video(src, dest):
    """A small H.264 copy for the site: 480 px wide, 700 kbit/s at most, faststart."""
    if dest.exists() and dest.stat().st_mtime >= src.stat().st_mtime:
        return True
    dest.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vf", "scale='min(480,iw)':-2,fps=30",
                        "-c:v", "libx264", "-crf", "30", "-maxrate", "700k", "-bufsize", "1400k",
                        "-preset", "slow", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", str(dest)])
    return r.returncode == 0


def build(posts):
    img_dir = SITE / "public" / "images" / "instagram"
    vid_dir = SITE / "public" / "videos" / "instagram"
    out, tiles = [], []
    for code, p in sorted(posts.items(), key=lambda kv: (kv[1]["date"], kv[0])):
        media = []
        for name in p["media"]:
            src = CACHE / p["account"] / f"{name}.jpg"
            if not src.exists():
                continue
            im = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
            im.thumbnail((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
            dest = img_dir / p["account"] / f"{name}.jpg"
            if not dest.exists() or dest.stat().st_mtime < src.stat().st_mtime:
                dest.parent.mkdir(parents=True, exist_ok=True)
                im.save(dest, "JPEG", quality=80, optimize=True, progressive=True)
            pic = f"/images/instagram/{p['account']}/{name}.jpg"
            if not media:
                tiles.append(ImageOps.fit(im, (TILE, TILE), Image.LANCZOS))
            clip = CACHE / p["account"] / f"{name}.mp4"
            if clip.exists() and web_video(clip, vid_dir / f"{name}.mp4"):
                media.append({"type": "video", "src": f"/videos/instagram/{name}.mp4", "poster": pic})
            else:
                media.append({"type": "img", "src": pic, "width": im.width, "height": im.height})
        if not media:
            continue
        out.append({"id": code, "source": p.get("source", "instagram"), "account": p["account"], "date": p["date"], "caption": p["caption"],
                    "url": p["url"], "media": media, "tile": len(tiles) - 1})
    rows = max(1, -(-len(tiles) // COLS))
    atlas = Image.new("RGB", (COLS * TILE, rows * TILE))
    for i, t in enumerate(tiles):
        atlas.paste(t, ((i % COLS) * TILE, (i // COLS) * TILE))
    img_dir.mkdir(parents=True, exist_ok=True)
    atlas.save(img_dir / "atlas.jpg", "JPEG", quality=84, optimize=True)
    data = {"atlas": {"src": "/images/instagram/atlas.jpg", "tile": TILE, "cols": COLS, "rows": rows}, "posts": out}
    (SITE / "src" / "data" / "instagram.json").write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n")
    by = {}
    for p in out:
        by[p["account"]] = by.get(p["account"], 0) + 1
    videos = sum(m["type"] == "video" for p in out for m in p["media"])
    print(f"{len(out)} posts on the timeline ({videos} with video):", ", ".join(f"@{a} {n}" for a, n in sorted(by.items())))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", action="store_true")
    ap.add_argument("--grid", action="append", default=[])
    a = ap.parse_args()
    posts = load()
    if a.api:
        from_api(posts)
    for g in a.grid:
        from_grid(posts, g)
    save(posts)
    build(posts)


if __name__ == "__main__":
    main()
