"""Render a vertical short: terminal chrome, ASCII Karl talking, word-timed captions."""
import json
import math
import re
import subprocess

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import brand
import voice
from ascii_me import AsciiMe

W, H, FPS = 1080, 1920, 30
PORTRAIT_Y = 330
CAP_TOP, CAP_W = 1470, 960


def _font(size, bold=False):
    return ImageFont.truetype(brand.FONT_BOLD if bold else brand.FONT_REGULAR, size)


def _chunks(words, max_chars=40):
    """Group words into caption chunks that never cross a sentence."""
    out, cur = [], []
    for w in words:
        ends_sentence = bool(cur) and cur[-1]["text"][-1:] in ".?!"
        if cur and (ends_sentence or w["line"] != cur[-1]["line"] or len(" ".join(x["text"] for x in cur + [w])) > max_chars):
            out.append(cur)
            cur = []
        cur.append(w)
    if cur:
        out.append(cur)
    return out


def _wrap(draw, words, font, width):
    rows, row = [], []
    for w in words:
        test = " ".join(x["text"] for x in row + [w])
        if row and draw.textlength(test, font=font) > width:
            rows.append(row)
            row = []
        row.append(w)
    if row:
        rows.append(row)
    return rows


SCRAMBLE = "#%&@*+=-:;<>/|01"


def _masthead_lines():
    html = (brand.SITE / "index.html").read_text()
    m = re.search(r'<pre class="banner banner-wide"[^>]*>(.*?)</pre>', html, re.S)
    return m.group(1).strip("\n").split("\n")


def _draw_masthead(d, lines, progress, rng):
    """The site's block-letter name, decoding in left to right like the logo."""
    f = _font(17, True)
    cw = d.textlength("M", font=f)
    width = max(len(l) for l in lines)
    x0 = (W - cw * width) / 2
    y0 = PORTRAIT_Y + 400  # where the portrait just dissolved
    for r, line in enumerate(lines):
        for c, ch in enumerate(line):
            if ch == " ":
                continue
            jitter = ((c * 73856093) ^ (r * 19349663)) % 997 / 997
            dd = (c / width) * 0.8 + jitter * 0.2 - (progress * 1.24 - 0.12)
            if dd > 0.12:
                continue
            if dd > 0:
                d.text((x0 + c * cw, y0 + r * 20), SCRAMBLE[int(rng.integers(len(SCRAMBLE)))], font=f, fill=brand.FG)
            else:
                d.text((x0 + c * cw, y0 + r * 20), ch, font=f, fill=brand.ACCENT)
    d.text((W / 2, y0 + len(lines) * 20 + 30), f"// {brand.SITE_URL}", font=_font(30, True), fill=brand.FG, anchor="mm")


def _static_layers(date_label):
    bg = Image.new("RGB", (W, H), brand.BG)
    # Soft phosphor glow behind the portrait.
    glow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(glow).ellipse((90, 380, 990, 1380), fill=60)
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    tint = Image.new("RGB", (W, H), (20, 52, 22))
    bg = Image.composite(tint, bg, glow)

    d = ImageDraw.Draw(bg)
    # Title bar, like the site's terminal window.
    d.rounded_rectangle((40, 60, W - 40, 150), radius=14, fill=brand.BG_RAISED, outline=(36, 60, 36), width=2)
    for i, c in enumerate(((255, 95, 86), (255, 189, 46), (39, 201, 63))):
        d.ellipse((76 + i * 40, 94, 98 + i * 40, 116), fill=c)
    f = _font(30)
    d.text((W / 2, 105), "karl@steltenpohl: ~/shorts", font=f, fill=brand.DIM, anchor="mm")
    d.text((W - 76, 105), date_label, font=_font(26), fill=brand.AMBER, anchor="rm")
    # Footer.
    d.text((60, H - 96), brand.SITE_URL, font=_font(34, True), fill=brand.ACCENT, anchor="lm")
    d.text((W - 60, H - 96), brand.HANDLE_X, font=_font(30), fill=brand.DIM, anchor="rm")

    shade = np.ones((H, W, 1), np.float32)
    shade[::3] = 0.78  # scanlines
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    v = ((xx - W / 2) / (W * 0.75)) ** 2 + ((yy - H / 2) / (H * 0.7)) ** 2
    shade *= np.clip(1.08 - v * 0.55, 0.45, 1)[..., None]
    return bg, shade


WIPE = 0.32  # seconds for a pose change to wipe down the portrait


def render(script, wav, words, out_path, date_label, poses=None):
    """poses: one pose dict per script line (see poses.plan); None = site portrait."""
    n_lines = max([w["line"] for w in words] + [0]) + 1
    poses = poses or [None] * n_lines
    cache = {}
    def me_for(pose):
        key = json.dumps(pose, sort_keys=True)
        if key not in cache:
            cache[key] = AsciiMe(pose)
        return cache[key]
    line_me = [me_for(poses[min(i, len(poses) - 1)]) for i in range(n_lines)]
    me = line_me[0]
    line_start = {}
    for w in words:
        line_start.setdefault(w["line"], w["start"])
    mouth = voice.envelope(wav, FPS)
    n = len(mouth)
    rng = np.random.default_rng(7)
    bg, shade = _static_layers(date_label)
    f_cmd = _font(50, True)
    f_cap = _font(60, True)
    chunks = _chunks(words)

    # Blinks every 2.5–5 s, four frames long.
    blinks = np.zeros(n)
    t = 1.2
    while t * FPS < n:
        i = int(t * FPS)
        blinks[i:i + 4] = [0.6, 1, 1, 0.5][: len(blinks[i:i + 4])]
        t += rng.uniform(2.5, 5.0)

    # Beats: every sentence after the first lands with a punch-in and a slice.
    starts = sorted({w["start"] for k, w in enumerate(words) if k and w["line"] != words[k - 1]["line"]})
    dur = n / FPS
    speech_end = words[-1]["end"] if words else dur
    mast = _masthead_lines()

    cmd = f"$ {script['screen_title']}"
    ph = me.rows * me.ch
    fade = np.clip((ph - np.arange(ph)) / 140.0, 0, 1)[:, None, None]  # portrait melts into the captions
    proc = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-i", str(wav),
         "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out_path)],
        stdin=subprocess.PIPE,
    )

    for i in range(n):
        t = i / FPS
        frame = bg.copy()
        d = ImageDraw.Draw(frame)

        # Typed command title; the cursor blinks after it.
        typed = cmd[: int(t * 34) + 1]
        rows = _wrap(d, [{"text": w} for w in typed.split(" ")], f_cmd, W - 120)
        y = 196
        for r in rows[:2]:
            d.text((60, y), " ".join(x["text"] for x in r), font=f_cmd, fill=brand.ACCENT)
            y += 62
        if int(t * 2) % 2 == 0:
            last = " ".join(x["text"] for x in rows[min(len(rows), 2) - 1])
            cx = 60 + d.textlength(last, font=f_cmd) + 8
            d.rectangle((cx, y - 58, cx + 26, y - 8), fill=brand.ACCENT)

        # Portrait, with the logo's effects on a timeline.
        m = float(mouth[i])
        since = min([t - x for x in starts if t >= x] or [9])
        punch = 0.07 * math.exp(-since / 0.18) if since < 1 else 0
        zoom = 1.0 + 0.14 * (t / dur) + punch
        outro = max(0.0, (t - speech_end - 0.15) / max(dur - speech_end - 0.15, 0.3))
        scan = None
        if t < 1.6:
            scan = (t / 1.4) * 1.24 - 0.12                 # decode in, top to bottom
        elif outro > 0:
            scan = 1.12 - outro * 1.3                       # de-rez, bottom up
        rain = max(0.0, 1 - max(0.0, t - 1.4) / 1.6)       # opening downpour
        cyc = (t - 4) % 15                                  # then a passing shower
        if t > 4 and cyc < 3:
            rain = max(rain, 0.7 * min(1, cyc / 0.6, (3 - cyc) / 0.6))
        rain = max(rain, min(1, outro * 1.5))
        ph = (t % 6) / 6
        sweep = (ph / 0.45, 0.45 * math.sin(ph / 0.45 * math.pi)) if ph < 0.45 else None
        slice_i = 1.0 if since < 0.13 else 0.0
        # Which pose: the line being spoken (held through the pause before the next).
        li = max([k for k, st in line_start.items() if t >= st - 0.05] or [0])
        cur_me = line_me[li]
        prev_me = line_me[li - 1] if li > 0 else cur_me
        since_switch = t - (line_start.get(li, 0) - 0.05)
        args = dict(t=t, mouth=m, blink=float(blinks[i]), dx=2.0 * math.sin(t * 0.9), dy=-1.2 * m,
                    zoom=zoom, scan=scan, rain=rain, ambient=0.42, sweep=sweep, rng=rng)
        if prev_me is not cur_me and since_switch < WIPE:
            # Pose change: the new face wipes down over the old, front torn by the slice glitch.
            prog = since_switch / WIPE
            args["rain"] = max(rain, 0.6)
            new = cur_me.frame(slice_i=1.0, **args)
            old = prev_me.frame(slice_i=1.0, **args)
            front = int(prog * 1.15 * new.shape[0])
            p = old.copy()
            p[:front] = new[:front]
        else:
            if prev_me is not cur_me and since_switch < WIPE + 0.12:
                slice_i = 1.0
            p = cur_me.frame(slice_i=slice_i, **args)
        p = (p * fade).astype(np.uint8)
        pim = Image.fromarray(p)
        small = pim.resize((p.shape[1] // 3, p.shape[0] // 3)).filter(ImageFilter.GaussianBlur(4))
        halo = np.asarray(small.resize(pim.size, Image.BILINEAR), np.float32) * 0.7
        y0 = PORTRAIT_Y
        region = np.asarray(frame.crop((0, y0, W, y0 + p.shape[0])), np.float32)
        x0 = (W - p.shape[1]) // 2
        region[:, x0:x0 + p.shape[1]] = np.maximum(region[:, x0:x0 + p.shape[1]], 0) + p + halo
        frame.paste(Image.fromarray(np.clip(region, 0, 255).astype(np.uint8)), (0, y0))

        # Captions: the chunk being spoken, current word lit.
        cur = next((c for c in chunks if c[0]["start"] - 0.05 <= t <= c[-1]["end"] + 0.25), None)
        if cur:
            rows = _wrap(d, cur, f_cap, CAP_W)
            y = CAP_TOP
            for r in rows:
                line_w = d.textlength(" ".join(w["text"] for w in r), font=f_cap)
                x = (W - line_w) / 2
                for w in r:
                    speaking = w["start"] <= t <= w["end"] + 0.05
                    said = t > w["end"]
                    col = brand.AMBER if speaking else (brand.FG if said else brand.DIM)
                    text = w["text"]
                    if 0 <= t - w["start"] < 0.07:  # a word decodes as it is said
                        text = "".join(SCRAMBLE[int(rng.integers(len(SCRAMBLE)))] if ch.isalnum() else ch for ch in text)
                    d.text((x, y), text, font=f_cap, fill=col)
                    x += d.textlength(w["text"] + " ", font=f_cap)
                y += 78

        if outro > 0:
            _draw_masthead(d, mast, min(1, outro * 1.6), rng)

        out = (np.asarray(frame, np.float32) * shade).astype(np.uint8)
        proc.stdin.write(out.tobytes())

    proc.stdin.close()
    if proc.wait() != 0:
        raise RuntimeError("ffmpeg failed")
    return out_path
