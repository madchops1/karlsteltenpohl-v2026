"""A library of portrait poses for ASCII Karl, and the daily rotation through them.

    python poses.py generate [name ...]   # redraw poses from the site portrait (Cloudflare FLUX.2)
    python poses.py calibrate              # find mouth/eyes/jaw in every pose (needs .venv-face)
    python poses.py sheet                  # contact sheet of all poses -> out/poses-sheet.jpg
    python poses.py plan 2027-01-05 5      # which pose each line of a short gets

Poses live in poses/<name>.png. poses/poses.json holds each pose's crop and
facial features, in the 1000 x 1000 space of its crop, which is what
ascii_me.AsciiMe expects. Only poses listed under "approved" are rotated.
"""
import base64
import concurrent.futures as cf
import datetime as dt
import io
import json
import subprocess
import sys
import urllib.error
import urllib.request
import uuid
from pathlib import Path

import brand

HERE = Path(__file__).parent
DIR = HERE / "poses"
DB = DIR / "poses.json"

IDENTITY = ("The same man as in the reference photo: identical face, eyes, nose, hair, beard, skin and age. "
            "He wears the same black baseball cap and the same dark blazer over a light knit t-shirt. "
            "Black and white studio photograph, head and shoulders, head in the upper middle of the frame with "
            "white space above the cap, soft key light, pure plain white seamless background, sharp, photographic. "
            "Hands below the shoulders or out of frame. ")
PROMPTS = {
    "direct": "Facing the camera squarely, neutral calm expression, looking straight into the lens.",
    "smile": "Looking straight into the camera with a slight warm smile, relaxed shoulders.",
    "three-quarter": "Head turned three-quarters to his left, eyes looking off camera, thoughtful expression.",
    "three-quarter-r": "Body and head turned three-quarters to his right, eyes back on the camera, confident.",
    "curious": "Head tilted slightly, one eyebrow raised, curious expression, looking at the camera.",
    "reflective": "Looking slightly down and to the side, reflective, mouth closed, calm.",
    "thinking": "Looking up and off to the side as if working out a problem, lips relaxed.",
    "arms-crossed": "Arms crossed over his chest, confident, looking into the camera. Framed from mid chest up.",
    "intense": "Tighter framing, serious focused expression, direct eye contact, slight frown of concentration.",
    "laugh": "Mid laugh, genuine and relaxed, eyes crinkled, looking near the camera.",
    "headphones": "Over-ear studio headphones resting around his neck, friendly look at the camera.",
    "explaining": "Talking mid sentence, mouth slightly open, eyebrows lifted, engaged, looking at the camera.",
}


# -- generate -------------------------------------------------------------
def _cf():
    return json.loads((HERE / "secrets" / "cloudflare.json").read_text())


def _flux(prompt, ref_jpeg, size=1024, steps=28):
    c = _cf()
    bd = uuid.uuid4().hex
    parts = [f'--{bd}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n'.encode()
             for n, v in [("prompt", prompt), ("width", size), ("height", size), ("steps", steps)]]
    parts.append(f'--{bd}\r\nContent-Disposition: form-data; name="input_image_0"; filename="ref.jpg"\r\n'
                 f'Content-Type: image/jpeg\r\n\r\n'.encode() + ref_jpeg + b"\r\n")
    parts.append(f"--{bd}--\r\n".encode())
    req = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{c['account_id']}/ai/run/@cf/black-forest-labs/flux-2-dev",
        data=b"".join(parts),
        headers={"Authorization": "Bearer " + c["api_token"], "Content-Type": f"multipart/form-data; boundary={bd}"})
    try:
        r = json.load(urllib.request.urlopen(req, timeout=300))
    except urllib.error.HTTPError as e:
        raise RuntimeError(e.read()[:400].decode(errors="replace"))
    return base64.b64decode(r["result"]["image"])


def generate(names=None):
    from PIL import Image
    DIR.mkdir(exist_ok=True)
    im = Image.open(brand.PORTRAIT).convert("RGB").resize((768, 768), Image.LANCZOS)
    b = io.BytesIO()
    im.save(b, "JPEG", quality=92)
    ref = b.getvalue()
    names = names or list(PROMPTS)

    def one(n):
        try:
            png = _flux(IDENTITY + PROMPTS[n], ref)
        except Exception as e:  # noqa: BLE001 - report and keep going
            return n, f"failed: {e}"
        Image.open(io.BytesIO(png)).convert("L").save(DIR / f"{n}.png")
        return n, "ok"

    with cf.ThreadPoolExecutor(4) as ex:
        for n, s in ex.map(one, names):
            print(n, s)


# -- calibrate ------------------------------------------------------------
# Where the hand-tuned site portrait puts things, in its 1000px crop. New poses
# are framed to match: same eye line, same eye-to-chin size, face centred.
EYE_Y, FACE_X, EYE_CHIN = 0.375, 0.49, 0.305

ORIGINAL = {
    "file": str(brand.PORTRAIT.relative_to(HERE.parent)),
    "crop": [300, 80, 1300, 1080],
    "mouth": [492, 537], "mouth_half_w": 80, "jaw": [290, 635, 715],
    "eyes": [[415, 372], [567, 377]], "eye_half": [34, 14], "focus": [492, 430],
}


def _features(lm, crop):
    """Mediapipe landmarks (image px) -> features in the crop's 1000px space."""
    x0, y0, x1, _ = crop
    s = 1000 / (x1 - x0)

    def P(i):
        return [(lm[i][0] - x0) * s, (lm[i][1] - y0) * s]

    def mid(a, b):
        pa, pb = P(a), P(b)
        return [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2]

    eyes = [mid(33, 133), mid(362, 263)]
    wl, wr = abs(P(133)[0] - P(33)[0]), abs(P(263)[0] - P(362)[0])
    # Skip an eye turned nearly out of view (foreshortened to under half the other).
    if min(wl, wr) < 0.45 * max(wl, wr):
        eyes = [eyes[0]] if wl > wr else [eyes[1]]
    eye_w = max(wl, wr)
    mouth = mid(13, 14)
    corners = abs(P(291)[0] - P(61)[0])
    # Jaw: face-oval x at mouth height on each side, chin at landmark 152.
    oval_l, oval_r = P(172), P(397)
    return {
        "crop": [round(v) for v in crop],
        "mouth": [round(mouth[0] - 12), round(mouth[1] - 9)],
        "mouth_half_w": round(max(40, corners * 0.57)),
        "jaw": [round(min(oval_l[0], oval_r[0]) - 20), round(max(oval_l[0], oval_r[0]) + 12), round(P(152)[1] + 35)],
        "eyes": [[round(v) for v in e] for e in eyes],
        "eye_half": [round(max(20, eye_w * 0.47)), round(max(9, eye_w * 0.19))],
        "focus": [round((sum(e[0] for e in eyes) / len(eyes) + mouth[0]) / 2),
                  round((sum(e[1] for e in eyes) / len(eyes) + mouth[1]) / 2 - 25)],
    }


def _frame(lm):
    """Crop box that frames this face the way the site portrait is framed."""
    eye_y = (lm[33][1] + lm[263][1]) / 2
    chin = lm[152][1]
    cx = (lm[234][0] + lm[454][0]) / 2
    S = (chin - eye_y) / EYE_CHIN
    left, top = cx - FACE_X * S, eye_y - EYE_Y * S
    return [left, top, left + S, top + S]


def calibrate():
    """Runs mediapipe in .venv-face (it pins old numpy), writes poses.json."""
    py = HERE / ".venv-face" / "bin" / "python"
    files = sorted(DIR.glob("*.png"))
    out = subprocess.run([str(py), str(HERE / "face_landmarks.py"), *map(str, files)],
                         check=True, stdout=subprocess.PIPE, text=True).stdout
    found = json.loads(out)
    db = json.loads(DB.read_text()) if DB.exists() else {"approved": [], "poses": {}}
    db["poses"]["original"] = ORIGINAL
    for f in files:
        lm = found.get(str(f))
        if not lm:
            print(f"{f.stem}: no face found, skipped")
            continue
        p = _features(lm, _frame(lm))
        p["file"] = str(f.relative_to(HERE.parent))
        db["poses"][f.stem] = p
        print(f.stem, p["crop"], "eyes", len(p["eyes"]))
    if not db["approved"]:
        db["approved"] = list(db["poses"])
    DB.write_text(json.dumps(db, indent=1))
    print(f"{len(db['poses'])} poses -> {DB}")


# -- rotation -------------------------------------------------------------
def load():
    db = json.loads(DB.read_text()) if DB.exists() else {"approved": ["original"], "poses": {"original": ORIGINAL}}
    return db


def plan(date, n_lines):
    """Pose names, one per script line.

    Each day leads with the next approved pose in turn, so consecutive shorts
    open on different faces. Within a short, the lead pose takes the first and
    last line and two other poses (picked from the date) cut in between, so the
    face changes at every sentence and the short ends where it started.
    """
    import random
    db = load()
    names = [n for n in db["approved"] if n in db["poses"]] or ["original"]
    try:
        day = dt.date.fromisoformat(str(date)).toordinal()
    except ValueError:
        day = sum(map(ord, str(date)))
    lead = names[day % len(names)]
    others = [n for n in names if n != lead] or [lead]
    rnd = random.Random(day)
    b = others[rnd.randrange(len(others))]
    c_pool = [n for n in others if n != b] or [b]
    c = c_pool[rnd.randrange(len(c_pool))]
    seq = [lead]
    for i in range(1, n_lines):
        seq.append(lead if i == n_lines - 1 else (b if i % 2 else c))
    return seq


def sheet(path=None):
    from PIL import Image, ImageDraw
    db = load()
    names = list(db["poses"])
    cols, size = 4, 400
    rows = (len(names) + cols - 1) // cols
    s = Image.new("RGB", (cols * size, rows * (size + 40)), "white")
    d = ImageDraw.Draw(s)
    for i, n in enumerate(names):
        p = db["poses"][n]
        im = Image.open(HERE.parent / p["file"]).convert("L")
        x0, y0, x1, y1 = p["crop"]
        pad = Image.new("L", (round(x1 - x0), round(y1 - y0)), 255)
        pad.paste(im, (round(-x0), round(-y0)))
        x, y = (i % cols) * size, (i // cols) * (size + 40)
        s.paste(pad.resize((size, size)).convert("RGB"), (x, y))
        mark = "" if n in db["approved"] else "  (not approved)"
        d.text((x + 10, y + size + 10), n + mark, fill="black")
    path = path or HERE / "out" / "poses-sheet.jpg"
    s.save(path, quality=85)
    print(path)


if __name__ == "__main__":
    cmd, args = (sys.argv[1], sys.argv[2:]) if len(sys.argv) > 1 else ("plan", [])
    if cmd == "generate":
        generate(args or None)
    elif cmd == "calibrate":
        calibrate()
    elif cmd == "sheet":
        sheet()
    elif cmd == "plan":
        print(plan(args[0] if args else dt.date.today().isoformat(), int(args[1]) if len(args) > 1 else 5))
