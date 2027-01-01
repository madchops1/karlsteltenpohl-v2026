"""Profile art that matches the site: YouTube banner, X header, ASCII avatar.

  .venv/bin/python banners.py   ->  out/brand/youtube-banner.png (2560x1440)
                                    out/brand/x-header.png       (1500x500)
                                    out/brand/avatar.png         (800x800)
"""
import re

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import brand
from ascii_me import AsciiMe

TAGLINE = "// director of engineering · the desire company"
SUB = "20 years building software, systems and teams"


def _masthead():
    html = (brand.SITE / "index.html").read_text()
    m = re.search(r'<pre class="banner banner-wide"[^>]*>(.*?)</pre>', html, re.S)
    return m.group(1).strip("\n").split("\n")


def _font(size, bold=False):
    return ImageFont.truetype(brand.FONT_BOLD if bold else brand.FONT_REGULAR, size)


def _crt(img, glow=0.6):
    """Scanlines, a soft glow and a vignette, like the site's crt mode."""
    a = np.asarray(img, np.float32)
    small = img.resize((img.width // 4, img.height // 4)).filter(ImageFilter.GaussianBlur(6))
    halo = np.asarray(small.resize(img.size, Image.BILINEAR), np.float32)
    a = np.maximum(a, a + halo * glow - 6)
    a[::3] *= 0.8
    h, w = a.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    v = ((xx - w / 2) / (w * 0.7)) ** 2 + ((yy - h / 2) / (h * 0.7)) ** 2
    a *= np.clip(1.06 - v * 0.5, 0.5, 1)[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def _block(draw, lines, x, y, size, fill):
    f = _font(size)
    lh = int(size * 1.08)
    for i, line in enumerate(lines):
        draw.text((x, y + i * lh), line, font=f, fill=fill)
    width = max(draw.textlength(l, font=f) for l in lines)
    return width, lh * len(lines)


def _portrait(height):
    me = AsciiMe()
    p = me.frame(0)
    ph = p.shape[0]
    fade = np.clip((ph - np.arange(ph)) / 160.0, 0, 1)[:, None, None]
    im = Image.fromarray((p * fade).astype(np.uint8))
    return im.resize((int(im.width * height / im.height), height), Image.LANCZOS)


def youtube_banner(path):
    W, H = 2560, 1440
    img = Image.new("RGB", (W, H), brand.BG)
    d = ImageDraw.Draw(img)
    # Everything that must be seen sits in the 1546x423 safe area in the middle.
    sx, sy = (W - 1546) // 2, (H - 423) // 2
    lines = _masthead()
    f_size = 21
    bw, bh = _block(d, lines, 0, -1000, f_size, brand.ACCENT)  # measure
    x = sx + 40
    y = sy + 40
    _block(d, lines, x, y, f_size, brand.ACCENT)
    d.text((x, y + bh + 28), TAGLINE, font=_font(40, True), fill=brand.FG)
    d.text((x, y + bh + 84), f"$ {SUB}_", font=_font(34), fill=brand.AMBER)
    # The portrait shows on desktop and TV, outside the safe area.
    por = _portrait(980)
    img.paste(por, (W - por.width - 10, H - por.height - 40), por.convert("L").point(lambda v: 255 if v > 8 else 0))
    d.text((W - 80, H - 80), brand.SITE_URL, font=_font(30), fill=brand.DIM, anchor="rs")
    _crt(img).save(path)


def x_header(path):
    W, H = 1500, 500
    img = Image.new("RGB", (W, H), brand.BG)
    d = ImageDraw.Draw(img)
    lines = _masthead()
    # The avatar covers the lower left on X, so the type sits right of centre.
    x, y = 470, 70
    bw, bh = _block(d, lines, x, y, 14, brand.ACCENT)
    d.text((x, y + bh + 20), TAGLINE, font=_font(27, True), fill=brand.FG)
    d.text((x, y + bh + 60), f"$ {SUB}_", font=_font(23), fill=brand.AMBER)
    d.text((W - 36, H - 30), brand.SITE_URL, font=_font(20), fill=brand.DIM, anchor="rs")
    _crt(img).save(path)


def avatar(path):
    S = 800
    img = Image.new("RGB", (S, S), brand.BG)
    me = AsciiMe(cols=100, rows=50, cell=(8, 16), font_size=13.3)
    p = Image.fromarray(me.frame(0))  # 800x800
    img.paste(p, (0, 0))
    _crt(img, glow=0.8).save(path)


if __name__ == "__main__":
    out = brand.ROOT / "out/brand"
    out.mkdir(parents=True, exist_ok=True)
    youtube_banner(out / "youtube-banner.png")
    x_header(out / "x-header.png")
    avatar(out / "avatar.png")
    print(out)
