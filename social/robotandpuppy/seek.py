"""Daily seek-and-find for @robotandpuppy.

  ../.venv/bin/python seek.py                      # today
  ../.venv/bin/python seek.py --date 2027-01-05
  ../.venv/bin/python seek.py --setting "a haunted bowling alley"
  ../.venv/bin/python seek.py --redo hero          # redo a step (brief, scene, hero); later steps redo too

Every day:
  1. brief  - a free text model invents a new setting, a new cast (nothing reused from
              out/history.json), and what Robot & Puppy wear there.
  2. scene  - FLUX.2 draws the crowded page in the coloring books' ink style, with the
              covers as style references, and with no robots or dogs in it.
  3. hero   - FLUX.2 draws a new, themed Robot & Puppy on plain white (character art and a
              cover as references); the white is cut away and the pair is set into a busy
              spot in the crowd at crowd size, so they appear exactly once and we know where.
  4. post   - post.png (1080x1350), solution.png (circled), caption.txt, meta.json.

Each step is saved in out/YYYY-MM-DD/ and reused on a re-run, so a failed day can be
resumed without paying for the earlier steps again.
"""
import argparse
import datetime as dt
import json
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import brief as brief_mod
import cfimage

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "out"
ART = ROOT / "art"
HISTORY = OUT / "history.json"
DAY_ONE = dt.date(2027, 1, 1)
STEPS = ["brief", "scene", "hero"]

SCENE_W, SCENE_H = 1536, 1920
CROP = 320          # side of the area searched for a busy hiding spot, in scene pixels
HERO_H = 150        # height of the pair (with hat) at mid-page, in scene pixels; scaled for depth below


STYLE = ("Clean, crisp, confident black ink outlines filled with bright, cheerful flat colors, like a classic "
         "hand-drawn seek-and-find picture book. Every character and object is clearly readable with clear outlines. "
         "No dust, no grain, no speckles, no stippling, no scratchy noise, no sketchy scribbles, no smudges.")


def scene_prompt(b):
    cast = ", ".join(b["cast"])
    gags = "; ".join(b["gags"])
    return f"""{STYLE}

A packed seek-and-find puzzle page in full color, seen from high above at a three-quarter angle. The ground of the setting fills the ENTIRE picture from edge to edge, fully colored, with no white background and no sky. It is one continuous busy place, not characters floating on a white page.

The setting: {b['setting']}. {b['scene']}

A huge crowd of about 300 small characters, smaller further away and bigger close up, packed close together and overlapping across the whole place, standing on the ground of the setting, every one clearly drawn and easy to make out. The crowd is NOT ordinary people: it is made only of these kinds of weird, fantastical characters, many of each kind, mixed together: {cast}. Every character is different and each is doing something different. The crowd is NOT spread evenly: characters gather in clumps and groups around the things happening, like packed queues at stalls, a tight parade line snaking through, a jostling crowd around a show, little groups chatting or playing, with a few looser gaps and paths between the clusters. Characters overlap and are partly hidden behind each other. Tiny funny moments hidden all over: {gags}.

The setting is broken into lots of small busy areas, stalls, platforms, paths and little structures spread all over the page, all with crisp clear detail. No single giant object, no domes or bubbles, no big empty shapes, no large blank or white areas.

No robots and no dogs anywhere. No signs, words or letters anywhere. No title, no border, no logo."""


def hero_prompt(b):
    return f"""{STYLE}

Draw exactly two characters standing side by side, full body, in full color, on a plain pure white background, with nothing else in the picture. Copy their designs from images 1 to 3 exactly. Use bold black outlines as thick as the outlines in image 4, so they fit into image 4, but keep both characters white like in images 1 to 3; only their hat and props are colored.

Robot, like the robot in images 1 and 3:
- a white box-shaped head that sits directly on top of the body, with NO neck at all
- eyes that are just two plain recessed square holes, nothing inside them, no pupils, no eyelids
- a wide toothy grid grin
- a perfectly SQUARE white box body, bare, with no clothes on it, with sharp corners and small square panels in each corner
- IMPORTANT: a big scratched hash mark (two vertical and two horizontal slash lines crossing, like #) gouged into the middle of the front of the body, always visible
- arms and legs that are just thick ribbed grey tubes, like bendy hoses. The arms end in open round tube ends. The legs are the same plain tubes all the way down, and their bottom ends just rest on the ground as open tube ends: NO hands, NO fingers, NO feet, NO shoes, NO caps, NO pads, NO discs at the ends
- today Robot has {b['robot_look']}; anything he holds is just balanced on or tucked into the end of a tube

Puppy, drawn exactly like the puppy in images 2 and 3, in the same simple hand-inked cartoon style as those images: a small scrappy white puppy drawn with loose, wiry ink lines, long floppy ears hanging down, a big black nose and its tongue out, standing or trotting on four legs. Not fluffy, not realistic, not a plush toy, not cute-shaded. Puppy stays white, with only his accessory in color. Today Puppy has {b['puppy_look']}.

Puppy is small: the top of his head reaches only to Robot's hip, like in image 3. He stands right next to Robot, almost touching. No ground, no shadow, no frame, no border, no other objects. No words or letters."""


def cutout(img):
    """The pair on white -> an RGBA cut-out: background is the white connected to the edges."""
    g = img.convert("L")
    a = np.asarray(g)
    ink = a < 200
    H, W = a.shape
    keep = np.ones_like(ink)
    keep[ink.mean(1) > 0.5, :] = False          # wipe any frame lines the model drew anyway
    keep[:, ink.mean(0) > 0.5] = False
    lab = Image.fromarray(np.where(ink & keep, 0, 255).astype(np.uint8))
    lab = lab.filter(ImageFilter.MinFilter(9))   # thicken the outline so small gaps close and the fill can't leak in
    pad = Image.new("L", (W + 2, H + 2), 255)
    pad.paste(lab, (1, 1))
    ImageDraw.floodfill(pad, (0, 0), 128)
    bg = np.asarray(pad)[1:-1, 1:-1] == 128
    m = Image.fromarray(np.where(bg, 0, 255).astype(np.uint8)).filter(ImageFilter.MinFilter(9))  # shrink back by the same amount
    m = m.filter(ImageFilter.GaussianBlur(1.2))
    out = img.convert("RGBA")
    out.putalpha(m)
    return out.crop(m.getbbox())


def pick_spot(scene, r):
    """Somewhere busy in the crowd: lots of small detail (crowds), not big flat shapes (stalls, arches)."""
    g = scene.convert("L").resize((SCENE_W // 4, SCENE_H // 4))
    edges = np.asarray(g.filter(ImageFilter.FIND_EDGES)).astype(float) / 255
    busy = (edges > 0.15).astype(float)
    W, H = scene.size
    c, step = CROP // 4, CROP // 16
    cands = []
    for y in range(int(H * 0.35) // 4, int(H * 0.9) // 4 - c, step):
        for x in range(int(W * 0.06) // 4, int(W * 0.94) // 4 - c, step):
            win = busy[y:y + c, x:x + c]
            # busy overall AND busy in every quarter, so no big flat object takes up part of it
            q = [win[:c // 2, :c // 2].mean(), win[:c // 2, c // 2:].mean(), win[c // 2:, :c // 2].mean(), win[c // 2:, c // 2:].mean()]
            cands.append((min(q), x * 4, y * 4))
    cands.sort(reverse=True)
    _, x, y = r.choice(cands[:max(5, len(cands) // 12)])
    return x, y


def feather(size, edge):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).rectangle((edge, edge, size - edge, size - edge), fill=255)
    return m.filter(ImageFilter.GaussianBlur(edge / 2.2))


def solution(img, center, radius):
    cx, cy = center
    dim = Image.blend(img, Image.new("RGB", img.size, (0, 0, 0)), 0.6)
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=255)
    sol = Image.composite(img, dim, mask)
    ImageDraw.Draw(sol).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), outline=(255, 210, 0),
                                width=max(4, img.width // 200))
    return sol


def caption(b, day_n):
    return (f"Day {day_n}: {b['setting']}\n\n{b['caption']}\n\n"
            f"Today's look: Robot with {b['robot_look']}, Puppy with {b['puppy_look']}.\n\n"
            "Found them? Drop a 🤖🐶 (no spoilers!). Answer tomorrow.\n\n"
            "#robotandpuppy #seekandfind #searchandfind #canyoufindit #puzzle #illustration #kidsbooks")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=dt.date.today().isoformat())
    ap.add_argument("--setting")
    ap.add_argument("--redo", choices=STEPS)
    a = ap.parse_args()
    date = dt.date.fromisoformat(a.date)
    day = OUT / date.isoformat()
    day.mkdir(parents=True, exist_ok=True)
    seed = int(date.strftime("%Y%m%d"))
    r = random.Random(seed)
    history = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    history = [h for h in history if h.get("date") != date.isoformat()]

    files = {"brief": day / "brief.json", "scene": day / "scene_raw.png", "hero": day / "hero.json"}
    if a.redo:
        for s in STEPS[STEPS.index(a.redo):]:
            files[s].unlink(missing_ok=True)

    if not files["brief"].exists():
        print("writing the brief…")
        files["brief"].write_text(json.dumps(brief_mod.write(history, date, a.setting), indent=2))
    b = json.loads(files["brief"].read_text())
    print(f"setting: {b['setting']}\ncast: {', '.join(b['cast'])}\nrobot: {b['robot_look']}\npuppy: {b['puppy_look']}")

    if not files["scene"].exists():
        print("drawing the scene…")
        img = cfimage.generate(scene_prompt(b), [],
                               width=SCENE_W, height=SCENE_H, seed=seed)
        img.save(files["scene"])
    scene = Image.open(files["scene"]).convert("RGB")

    if not files["hero"].exists():
        print("drawing Robot & Puppy…")
        x, y = pick_spot(scene, r)
        look = scene.crop((x - CROP // 2, y - CROP // 2, x + CROP * 3 // 2, y + CROP * 3 // 2))
        out = cfimage.generate(hero_prompt(b), [ART / "robot.png", ART / "puppy.png", ART / "cover1.png", look],
                               width=1024, height=768, seed=seed + 1)
        out.save(day / "pair_raw.png")
        files["hero"].write_text(json.dumps({"x": x, "y": y, "size": CROP}))
    hero = json.loads(files["hero"].read_text())
    pair = cutout(Image.open(day / "pair_raw.png").convert("RGB"))
    depth = 0.6 + 0.8 * (hero["y"] + CROP / 2) / SCENE_H     # things further down the page are closer
    ph = round(HERO_H * depth)
    pair = pair.resize((round(pair.width * ph / pair.height), ph), Image.LANCZOS)
    pair.save(day / "pair.png")
    x = hero["x"] + (CROP - pair.width) // 2
    y = hero["y"] + (CROP - pair.height) // 2
    full = scene.copy()
    sh = Image.new("L", full.size, 0)
    ImageDraw.Draw(sh).ellipse((x + pair.width * 0.1, y + pair.height * 0.9, x + pair.width * 0.9, y + pair.height * 1.04), fill=110)
    full = Image.composite(Image.new("RGB", full.size, (0, 0, 0)), full, sh.filter(ImageFilter.GaussianBlur(5)))
    full.paste(pair, (x, y), pair)
    full.save(day / "scene_full.png")
    cx, cy = x + pair.width / 2, y + pair.height / 2

    k = 1080 / SCENE_W
    post = full.resize((1080, 1350), Image.LANCZOS)
    post.save(day / "post.png")
    center = (cx * k, cy * k)
    solution(post, center, max(pair.size) * k * 0.75).save(day / "solution.png")
    day_n = (date - DAY_ONE).days + 1
    (day / "caption.txt").write_text(caption(b, day_n))
    (day / "meta.json").write_text(json.dumps({"date": date.isoformat(), "day": day_n, "center": center,
                                               "crop": hero, "setting": b["setting"]}, indent=2))
    history.append({"date": date.isoformat(), "setting": b["setting"], "cast": b["cast"]})
    HISTORY.write_text(json.dumps(sorted(history, key=lambda h: h["date"]), indent=2))
    print(f"done -> {day / 'post.png'}")


if __name__ == "__main__":
    main()
