"""Daily seek-and-find for @robotandpuppy.

  ../.venv/bin/python seek.py                      # today
  ../.venv/bin/python seek.py --date 2027-01-05
  ../.venv/bin/python seek.py --setting "a haunted bowling alley"
  ../.venv/bin/python seek.py --slot bonus-01        # an extra puzzle outside the daily series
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
import zlib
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
HERO_H = 105        # height of the pair (with hat) at mid-page, in scene pixels; scaled for depth below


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


# Fallbacks for briefs written before they carried color and pose.
COLORS = ["tomato red", "teal", "mustard yellow", "lilac purple", "lime green", "sky blue", "tangerine orange", "hot pink"]
FURS = ["caramel brown", "pale grey with brown patches", "golden", "cream with black spots", "ginger", "chocolate brown"]
POSES = ["Robot mid-jump with both tube arms up, Puppy leaping beside him",
         "Robot bending down to pat Puppy, who sits up begging",
         "Robot running with one tube leg kicked back, Puppy chasing at his heels",
         "Robot waving at the crowd, Puppy sitting on Robot's shoulder",
         "Robot dancing on one leg, Puppy rolling on his back",
         "Robot carrying Puppy in both tube arms",
         "Robot tiptoeing, Puppy sniffing the ground ahead",
         "Robot pointing at something far away, Puppy looking the same way"]


def hero_prompt(b, r):
    robot_color = b.get("robot_color") or r.choice(COLORS)
    puppy_color = b.get("puppy_color") or r.choice(FURS)
    pose = b.get("pose") or r.choice(POSES)
    return _hero_prompt(b, robot_color, puppy_color, pose)


def _hero_prompt(b, robot_color, puppy_color, pose):
    return f"""{STYLE}

Draw exactly two characters, full body, fully colored, on a plain pure white background, with nothing else in the picture. Copy their designs from images 1 to 3 exactly, but color them in fully, with the same flat colors, shading and bold black outlines as the characters in image 4, so they look like they belong in image 4's crowd.

What they are doing: {pose}. Draw them in this pose, in motion, not stiffly posed for the camera.

Robot, like the robot in images 1 and 3:
- a box-shaped head that sits directly on top of the body, with NO neck at all
- eyes that are just two plain recessed square holes, nothing inside them, no pupils, no eyelids
- a wide toothy grid grin
- head and body both painted {robot_color}, with the usual colored shading; arms and legs grey
- a perfectly SQUARE box body, bare, with no clothes on it, with sharp corners and small square panels in each corner
- IMPORTANT: a big scratched hash mark (two vertical and two horizontal slash lines crossing, like #) gouged into the middle of the front of the body, always visible
- arms and legs that are just thick ribbed grey tubes, like bendy hoses. The arms end in open round tube ends. The legs are the same plain tubes all the way down, and their bottom ends just rest on the ground as open tube ends: NO hands, NO fingers, NO feet, NO shoes, NO caps, NO pads, NO discs at the ends
- today Robot has {b['robot_look']}; anything he holds is just balanced on or tucked into the end of a tube

Puppy, drawn exactly like the puppy in images 2 and 3, in the same simple hand-inked cartoon style as those images: a small scrappy puppy with {puppy_color} fur, drawn with loose, wiry ink lines, long floppy ears hanging down, a big black nose and its tongue out, in the pose described above. Not fluffy, not realistic, not a plush toy. Fully colored: his fur is {puppy_color}, pink tongue, black nose. Today Puppy has {b['puppy_look']}.

Puppy is small: standing, the top of his head reaches only to Robot's hip, like in image 3. He stays close to Robot, touching or almost touching. No ground, no shadow, no frame, no border, no other objects. No words or letters."""


def cutout(img):
    """The pair on white -> an RGBA cut-out: background is the white connected to the edges."""
    a = np.asarray(img.convert("RGB"))
    ink = a.min(axis=2) < 200                    # anything that isn't near-white: outlines and colored fills
    H, W = ink.shape
    keep = np.ones_like(ink)
    keep[ink.mean(1) > 0.92, :] = False         # wipe frame lines the model drew anyway: they run (nearly) edge to edge,
    keep[:, ink.mean(0) > 0.92] = False         # which a solid-colored body never does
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
    """Somewhere busy in the crowd: lots of small, many-colored detail, not big flat shapes or one-color textures."""
    g = scene.convert("L").resize((SCENE_W // 4, SCENE_H // 4))
    edges = np.asarray(g.filter(ImageFilter.FIND_EDGES)).astype(float) / 255
    busy = (edges > 0.15).astype(float)
    hsv = np.asarray(scene.convert("RGB").resize((SCENE_W // 4, SCENE_H // 4)).convert("HSV")).astype(int)
    hue = np.where(hsv[..., 1] > 60, hsv[..., 0] * 12 // 256, -1)   # 12 hue bins; greys and whites don't count
    W, H = scene.size
    c, step = CROP // 4, CROP // 16
    cands = []
    for y in range(int(H * 0.35) // 4, int(H * 0.9) // 4 - c, step):
        for x in range(int(W * 0.06) // 4, int(W * 0.94) // 4 - c, step):
            win = busy[y:y + c, x:x + c]
            # busy overall AND busy in every quarter, so no big flat object takes up part of it
            q = [win[:c // 2, :c // 2].mean(), win[:c // 2, c // 2:].mean(), win[c // 2:, :c // 2].mean(), win[c // 2:, c // 2:].mean()]
            # a crowd is many differently colored characters; a woven path, cobbles or a glass jar is one color
            h = hue[y:y + c, x:x + c]
            n = np.bincount(h[h >= 0], minlength=12) / h.size
            colors = int((n > 0.04).sum())
            cands.append((min(q) * min(colors, 6), x * 4, y * 4))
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
    head = f"Day {day_n}: {b['setting']}" if day_n else f"Bonus puzzle: {b['setting']}"
    look = "Today's look" if day_n else "The look"
    return (f"{head}\n\n{b['caption']}\n\n"
            f"{look}: Robot with {b['robot_look']}, Puppy with {b['puppy_look']}.\n\n"
            f"Found them? Drop a 🤖🐶 (no spoilers!). {'Answer tomorrow' if day_n else 'Answer in our Stories tomorrow'}.\n\n"
            "#robotandpuppy #seekandfind #searchandfind #canyoufindit #puzzle #illustration #kidsbooks")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=dt.date.today().isoformat())
    ap.add_argument("--setting")
    ap.add_argument("--redo", choices=STEPS)
    ap.add_argument("--slot", help="a bonus puzzle outside the daily series, e.g. bonus-01: no day number")
    a = ap.parse_args()
    date = dt.date.fromisoformat(a.date)
    key = a.slot or date.isoformat()
    day = OUT / key
    day.mkdir(parents=True, exist_ok=True)
    seed = int(date.strftime("%Y%m%d")) if not a.slot else zlib.crc32(key.encode()) % 10**8
    r = random.Random(seed)
    history = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    history = [h for h in history if h.get("date") != key]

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
        out = cfimage.generate(hero_prompt(b, r), [ART / "robot.png", ART / "puppy.png", ART / "cover1.png", look],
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
    ImageDraw.Draw(sh).ellipse((x + pair.width * 0.1, y + pair.height * 0.9, x + pair.width * 0.9, y + pair.height * 1.04), fill=60)
    full = Image.composite(Image.new("RGB", full.size, (0, 0, 0)), full, sh.filter(ImageFilter.GaussianBlur(5)))
    full.paste(pair, (x, y), pair)
    full.save(day / "scene_full.png")
    cx, cy = x + pair.width / 2, y + pair.height / 2

    k = 1080 / SCENE_W
    post = full.resize((1080, 1350), Image.LANCZOS)
    post.save(day / "post.png")
    center = (cx * k, cy * k)
    solution(post, center, max(pair.size) * k * 0.75).save(day / "solution.png")
    day_n = None if a.slot else (date - DAY_ONE).days + 1
    (day / "caption.txt").write_text(caption(b, day_n))
    (day / "meta.json").write_text(json.dumps({"date": key, "day": day_n, "center": center,
                                               "crop": hero, "setting": b["setting"]}, indent=2))
    history.append({"date": key, "setting": b["setting"], "cast": b["cast"]})
    HISTORY.write_text(json.dumps(sorted(history, key=lambda h: h["date"]), indent=2))
    print(f"done -> {day / 'post.png'}")


if __name__ == "__main__":
    main()
