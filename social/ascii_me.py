"""ASCII Karl: the site portrait as phosphor glyphs, with the masthead's effects.

The photo is cut out from its white backdrop, then warped per frame (jaw drops
with the voice, lids close on a blink, the head sways, the camera pushes in)
before it is sampled into a grid of glyph cells. The look follows the live 3D
logo (src/banner3d.js): brightness tiers that mix ASCII with katakana, kanji,
Greek and Cyrillic and shimmer on per-cell clocks, | \\ / - _ along the
silhouette, digital rain that re-inks what it passes, a decode scan, a light
sweep and a row-slice glitch. Glyphs come from a pre-rendered atlas, so a frame
is a numpy gather.
"""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import brand

# Same tiers as the logo: dark -> bright.
SIDE = [".･ﾞ'", ":ｰｨｬ", "-=ﾆﾍλ", "+ﾉﾂｿπ"]
FRONT = ["+*ｷｼﾂ≡", "#%ﾎﾀﾈﾓΣ¥", "%&@ﾑﾒﾜЖΩ", "@@@%電夢光"]
TIERS = SIDE + FRONT
EDGES = "|\\-_/"
KANA = "ｱｶｻﾀﾅﾊﾏﾔﾗﾜｦﾝ電脳01"
SCRAMBLE = "#%&@*+=-:;<>/\\|01"
RAMP = " .,:;-=+*cox#%@"  # density ramp: what makes the face read
SHIMMER = 0.28            # share of cells that shimmer through the logo's tiers
GLYPHS = [" "] + sorted(set("".join(TIERS) + EDGES + KANA + SCRAMBLE + RAMP[1:]))
GI = {g: i for i, g in enumerate(GLYPHS)}
LEVELS = 12
STOPS = np.array([[8, 46, 12], brand.ACCENT, [225, 255, 220]], np.float32)  # logo's shade ramp
# Fallback for katakana/kanji (JetBrains Mono has none; Hiragino lacks half-width kana).
CJK_FONTS = ["/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/System/Library/Fonts/Hiragino Sans GB.ttc",
             "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"]

# The default pose: the site portrait. A pose is a source image, the crop that
# frames head and shoulders, and features in that crop's 1000 x 1000 space
# (poses.py finds them for generated poses).
DEFAULT_POSE = {
    "file": "public/images/profile.jpg",
    "crop": [300, 80, 1300, 1080],
    "mouth": [492, 537], "mouth_half_w": 80,
    "jaw": [290, 635, 715],          # beard left/right edge, chin bottom
    "eyes": [[415, 372], [567, 377]], "eye_half": [34, 14],
    "focus": [492, 430],             # zoom centre: between eyes and mouth
}
_ATLAS = {}


def _smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def shade(t):
    x = np.clip(t, 0, 1) * (len(STOPS) - 1)
    i = np.minimum(len(STOPS) - 2, np.floor(x)).astype(int)
    f = x - i
    return STOPS[i] + (STOPS[i + 1] - STOPS[i]) * f


def cell_hash(c, r):
    return ((np.asarray(c).astype(np.int64) * 73856093) ^ (np.asarray(r).astype(np.int64) * 19349663)) % 997


class AsciiMe:
    def __init__(self, pose=None, cols=135, rows=68, cell=(8, 16), font_size=13.3):
        self.cols, self.rows = cols, rows
        self.cw, self.ch = cell
        self.sub = 4
        self.ww = cols * self.sub
        self.wh = rows * self.sub * 2
        p = pose or DEFAULT_POSE
        self.pose = p
        self.k = self.ww / 1000  # features are in the crop's 1000px space

        src = Image.open(brand.SITE / p["file"]).convert("L")
        x0, y0, x1, y1 = (round(v) for v in p["crop"])
        framed = Image.new("L", (x1 - x0, y1 - y0), 255)  # a crop past the edge is more white backdrop
        framed.paste(src, (-x0, -y0))
        im = framed.resize((self.ww, self.wh), Image.LANCZOS)
        lum = np.asarray(im, dtype=np.float32) / 255.0
        blur = np.asarray(im.filter(ImageFilter.GaussianBlur(7)), dtype=np.float32) / 255.0
        self.lum = np.clip(lum + 1.6 * (lum - blur), 0, 1)  # local contrast for the features
        self.mask = self._cutout(im)

        s = self.sub
        cl = self.lum.reshape(rows, s * 2, cols, s).mean(axis=(1, 3))
        cm = self.mask.reshape(rows, s * 2, cols, s).mean(axis=(1, 3))
        q = np.linspace(0, 1, 64)
        self.eq_x = np.quantile(np.sort(cl[cm > 0.5]), q)
        self.eq_y = q ** 1.35

        rr, cc = np.mgrid[0:rows, 0:cols]
        self.rr, self.cc = rr, cc
        self.h = cell_hash(cc, rr)
        self.h_col = cell_hash(np.arange(cols), np.full(cols, 5))
        self.h_col11 = cell_hash(np.arange(cols), np.full(cols, 11))
        width = max(len(t) for t in TIERS)
        self.tier_len = np.array([len(t) for t in TIERS])
        self.tier_tab = np.array([[GI[t[j % len(t)]] for j in range(width)] for t in TIERS])
        self.kana = np.array([GI[g] for g in KANA])
        self.ramp = np.array([GI[g] for g in RAMP])
        self.scramble = np.array([GI[g] for g in SCRAMBLE])
        self.edge_ix = {e: GI[e] for e in EDGES}
        key = (font_size, cell)
        if key not in _ATLAS:
            self._build_atlas(font_size)
            _ATLAS[key] = self.atlas
        self.atlas = _ATLAS[key]

    # -- setup ------------------------------------------------------------
    def _cutout(self, im):
        """Subject mask: everything not connected to the border through bright pixels."""
        bw = im.point(lambda v: 255 if v > 228 else 0)
        for x in range(0, bw.width, 8):
            for y in (0,):  # not the bottom edge: a white t-shirt runs off it
                if bw.getpixel((x, y)) == 255:
                    ImageDraw.floodfill(bw, (x, y), 128)
        for y in range(0, bw.height * 3 // 4, 8):
            for x in (0, bw.width - 1):
                if bw.getpixel((x, y)) == 255:
                    ImageDraw.floodfill(bw, (x, y), 128)
        m = (np.asarray(bw) != 128).astype(np.float32)
        m = Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2))
        return np.asarray(m, dtype=np.float32) / 255.0

    def _build_atlas(self, size):
        mono = ImageFont.truetype(brand.FONT_BOLD, size)
        cjk = None
        for p in CJK_FONTS:
            try:
                cjk = ImageFont.truetype(p, size)
                break
            except OSError:
                continue
        cw, ch = self.cw, self.ch
        atlas = np.zeros((len(GLYPHS), LEVELS, ch, cw, 3), dtype=np.uint8)
        for gi, g in enumerate(GLYPHS):
            if g == " ":
                continue
            wide = ord(g) >= 0x3000 and ord(g) < 0xFF00
            font = cjk if (ord(g) >= 0x3000) and cjk else mono
            # Render on a wider tile, then squeeze to the cell (kanji are wide).
            tw = cw * 2 if wide else cw
            tile = Image.new("L", (tw, ch), 0)
            ImageDraw.Draw(tile).text((tw / 2, ch / 2), g, font=font, fill=255, anchor="mm")
            if tw != cw:
                tile = tile.resize((cw, ch), Image.LANCZOS)
            a = np.asarray(tile, np.float32)[..., None] / 255.0
            for li in range(LEVELS):
                atlas[gi, li] = (a * shade(li / (LEVELS - 1))).astype(np.uint8)
        self.atlas = atlas

    # -- per frame ----------------------------------------------------------
    def _warp(self, mouth, blink, dx, dy, zoom):
        h, w = self.wh, self.ww
        k = self.k
        ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)
        P = self.pose
        fx, fy = P["focus"][0] * k, P["focus"][1] * k
        sx = fx + (xs - fx) / zoom - dx
        sy = fy + (ys - fy) / zoom - dy

        mx, my = P["mouth"][0] * k, P["mouth"][1] * k
        jl, jr, chin = (v * k for v in P["jaw"])
        drop = mouth * 30.0 * k
        wx = _smooth(1 - np.abs(sx - mx) / ((jr - jl) / 2))
        below = sy > my
        fade = 1 - _smooth((sy - chin) / (90 * k))
        src_y = sy - drop * wx * np.where(below, fade, 0)

        for ex, ey in P["eyes"]:
            ex, ey = ex * k, ey * k
            ax, ay = P["eye_half"][0] * k, P["eye_half"][1] * k
            inside = _smooth(1 - np.sqrt(((sx - ex) / ax) ** 2 + ((sy - ey) / ay) ** 2))
            src_y = src_y - blink * inside * (ay * 1.6)

        xi = np.clip(sx, 0, w - 1).astype(np.int32)
        yi = np.clip(src_y, 0, h - 1).astype(np.int32)
        outside = (sx < 0) | (sx > w - 1)
        lum = self.lum[yi, xi]
        mask = np.where(outside, 0.0, self.mask[yi, xi])

        mhw = P["mouth_half_w"] * k
        open_h = drop * _smooth(1 - np.abs(sx - mx) / mhw)
        gap = below & (sy - my < open_h) & (open_h > 0.6)
        teeth = gap & (sy - my < open_h * 0.28) & (np.abs(sx - mx) < mhw * 0.55) & (mouth > 0.45)
        lum = np.where(teeth, 0.95, np.where(gap, 0.04, lum))
        mask = np.where(gap & ~teeth, 0.0, mask)
        return lum, mask

    def frame(self, t=0.0, mouth=0.0, blink=0.0, dx=0.0, dy=0.0, zoom=1.0,
              scan=None, rain=0.0, ambient=0.0, sweep=None, slice_i=0.0, rng=None):
        """One portrait frame as RGB uint8 (rows*ch, cols*cw).

        scan:    decode progress (None = done); cells ahead are blank, on the
                 front they flicker through bright katakana.
        rain:    digital rain through the subject, 0..1; ambient: faint rain in
                 the empty space around it.
        sweep:   (position 0..1 across the frame, intensity) of a moving light.
        slice_i: row-slice glitch strength, 0..1.
        """
        rng = rng if rng is not None else np.random.default_rng()
        R, C = self.rows, self.cols
        lum, mask = self._warp(mouth, blink, dx, dy, zoom)
        s = self.sub
        cl = lum.reshape(R, s * 2, C, s).mean(axis=(1, 3))
        cov = mask.reshape(R, s * 2, C, s).mean(axis=(1, 3))
        # Tone plus a lift on the face's own edges (eyes, brows, beard line).
        fy, fx = np.gradient(cl)
        L = np.clip(0.1 + 0.9 * np.interp(cl, self.eq_x, self.eq_y) + 0.25 * np.clip(np.hypot(fx, fy) * 2.0, 0, 1), 0, 1)
        subject_hint = (cov > 0.5).astype(np.float32)
        if sweep:
            pos, inten = sweep
            u = (self.cc / C) * 0.8 + (self.rr / R) * 0.35  # a slightly diagonal band
            L = L + inten * np.exp(-((u - (pos * 1.4 - 0.2)) ** 2) / 0.004) * subject_hint
        L = np.clip(L, 0, 1)
        subject = cov > 0.5

        h = self.h
        # Tier glyphs, each cell re-rolling on its own slow clock (the shimmer).
        tier = np.minimum(len(TIERS) - 1, (L * len(TIERS)).astype(int))
        slot = (h + np.floor(t * (0.5 + (h % 7) * 0.2)).astype(int) + h) % self.tier_len[tier]
        shimmer = self.tier_tab[tier, slot]
        ramp = self.ramp[np.minimum(len(RAMP) - 1, np.round(L * (len(RAMP) - 1)).astype(int))]
        # Which cells shimmer drifts slowly, so the sparkle wanders over the face.
        sh = (cell_hash(self.cc, self.rr + int(t * 1.5)) / 997) < SHIMMER
        glyph = np.where(sh & (L > 0.2), shimmer, ramp)
        level = np.minimum(1, L * 1.1)

        # Silhouette: Sobel on coverage, x scaled for the cell aspect.
        p = np.pad(cov, 1)
        gx = (p[:-2, 2:] + 2 * p[1:-1, 2:] + p[2:, 2:] - p[:-2, :-2] - 2 * p[1:-1, :-2] - p[2:, :-2]) / 0.6
        gy = p[2:, :-2] + 2 * p[2:, 1:-1] + p[2:, 2:] - p[:-2, :-2] - 2 * p[:-2, 1:-1] - p[:-2, 2:]
        edge = (np.hypot(gx, gy) > 2.2) & subject
        ang = np.arctan2(gy, gx) % np.pi
        q = np.round(ang / (np.pi / 4)).astype(int) % 4
        ech = np.select([q == 0, q == 1, q == 2],
                        [self.edge_ix["|"], self.edge_ix["\\"], np.where(gy > 0, self.edge_ix["_"], self.edge_ix["-"])],
                        self.edge_ix["/"])
        glyph = np.where(edge, ech, glyph)
        level = np.where(edge, 0.25 + L * 0.3, level)

        tick = int(t * 14)
        visible = subject.copy()
        # Rain: about half the columns carry a drop, each on its own speed.
        if rain > 0 or ambient > 0:
            trail = max(3.0, R * 0.7)
            hc = self.h_col11
            speed = R * (0.55 + (hc % 10) * 0.09)
            head = ((t * speed + hc * 3.1) % (R + trail * 1.6)) - trail * 0.3
            d = head[None, :] - self.rr
            drop = np.where((d >= 0) & (d < trail), (1 - d / trail) * np.where(d < 1, 1.25, 1.0), 0.0)
            drop = drop * (self.h_col % 9 < 4)[None, :]
            kana = self.kana[cell_hash(self.cc, self.rr + tick) % len(self.kana)]
            wet = subject & (drop * rain > 0.3)
            glyph = np.where(wet, kana, glyph)
            level = np.where(wet, np.minimum(1, 0.4 + L * 0.35 + (drop * rain - 0.3) * 0.8), level)
            amb = drop * max(rain * 0.6, ambient)
            dry = ~subject & (amb > 0.35)
            glyph = np.where(dry, kana, glyph)
            level = np.where(dry, (amb - 0.35) * 0.7, level)
            visible |= dry

        # Decode scan, top to bottom with a ragged front.
        if scan is not None:
            W = 0.12
            d = (self.rr / R) * 0.8 + (h / 997) * 0.2 - scan
            ahead = d > W
            on_front = (d > 0) & ~ahead
            lit = on_front & (subject | (h % 9 == 0))
            glyph = np.where(lit, self.kana[rng.integers(0, len(self.kana), glyph.shape)], glyph)
            level = np.where(lit, rng.uniform(0.6, 1.0, glyph.shape), level)
            visible = (visible & ~on_front & ~ahead) | lit

        level_i = np.clip(np.round(level * (LEVELS - 1)), 0, LEVELS - 1).astype(int)
        glyph = np.where(visible, glyph, 0)

        # Slice: bands of rows slip sideways and read as noise.
        if slice_i > 0:
            st = int(t * 9)
            band = cell_hash(np.arange(R) // 3, np.full(R, st))
            shift = np.where(band % 3 == 0, ((band % 2) * 2 - 1) * (3 + band % 9) * slice_i, 0).astype(int)
            for r in np.nonzero(shift)[0]:
                glyph[r] = np.roll(glyph[r], shift[r])
                level_i[r] = np.roll(level_i[r], shift[r])
                lit = glyph[r] > 0
                glyph[r][lit] = self.scramble[cell_hash(self.cc[r] + tick, self.rr[r])[lit] % len(self.scramble)]

        tiles = self.atlas[glyph, level_i]
        return tiles.transpose(0, 2, 1, 3, 4).reshape(R * self.ch, C * self.cw, 3)


if __name__ == "__main__":
    import sys
    me = AsciiMe()
    out = sys.argv[1] if len(sys.argv) > 1 else "ascii_me.png"
    fr = [me.frame(t=3), me.frame(t=3, rain=1, ambient=0.4), me.frame(t=0.5, scan=0.45), me.frame(t=4, sweep=(0.5, 0.7), slice_i=1)]
    Image.fromarray(np.concatenate([np.concatenate(fr[:2], 1), np.concatenate(fr[2:], 1)], 0)).save(out)
    print(out)
