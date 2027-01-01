"""Cloudflare Workers AI image generation (free daily allowance). Prompt + optional reference images in, image out."""
import base64
import io
import json
from pathlib import Path

import httpx
from PIL import Image

KEY_FILE = Path(__file__).resolve().parent.parent / "secrets" / "cloudflare.json"
MODEL = "@cf/black-forest-labs/flux-2-dev"


def _creds():
    c = json.loads(KEY_FILE.read_text())
    if "PASTE" in c.get("account_id", "") + c.get("api_token", ""):
        raise SystemExit(f"Fill in {KEY_FILE}")
    return c["account_id"], c["api_token"]


def _png(img, max_side=1024):
    img = Image.open(img) if isinstance(img, (str, Path)) else img
    img = img.convert("RGB")
    img.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()


def generate(prompt, refs=(), width=1024, height=1280, steps=None, seed=None, guidance=None, model=MODEL):
    acct, token = _creds()
    data = {"prompt": prompt, "width": str(width), "height": str(height)}
    if steps:
        data["steps"] = str(steps)
    if seed is not None:
        data["seed"] = str(seed)
    if guidance:
        data["guidance"] = str(guidance)
    files = {f"input_image_{i}": (f"ref{i}.png", _png(r), "image/png") for i, r in enumerate(refs)}
    r = httpx.post(f"https://api.cloudflare.com/client/v4/accounts/{acct}/ai/run/{model}",
                   headers={"Authorization": f"Bearer {token}"}, data=data, files=files or {"_": ("", b"")} if False else files,
                   timeout=300)
    ctype = r.headers.get("content-type", "")
    if r.status_code != 200:
        raise RuntimeError(f"Cloudflare {r.status_code}: {r.text[:800]}")
    if ctype.startswith("image/"):
        return Image.open(io.BytesIO(r.content)).convert("RGB")
    j = r.json()
    img = (j.get("result") or {}).get("image")
    if not img:
        raise RuntimeError(f"No image in response: {json.dumps(j)[:800]}")
    return Image.open(io.BytesIO(base64.b64decode(img))).convert("RGB")
