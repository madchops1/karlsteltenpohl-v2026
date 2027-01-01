"""Gemini image generation: a prompt plus reference images in, one image out."""
import base64
import io
import json
from pathlib import Path

import httpx
from PIL import Image

ROOT = Path(__file__).resolve().parent
KEY_FILE = ROOT.parent / "secrets" / "gemini.json"
MODEL = "gemini-3-pro-image"
URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"


def _key():
    k = json.loads(KEY_FILE.read_text()).get("api_key", "")
    if not k or "PASTE" in k:
        raise SystemExit(f"Put your Gemini API key in {KEY_FILE}")
    return k


def _part(img):
    buf = io.BytesIO()
    img.convert("RGB").save(buf, "PNG")
    return {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(buf.getvalue()).decode()}}


def generate(prompt, refs=(), aspect="4:5", size="2K", model=MODEL):
    parts = [_part(Image.open(r) if isinstance(r, (str, Path)) else r) for r in refs] + [{"text": prompt}]
    body = {
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": aspect, "imageSize": size}},
    }
    r = httpx.post(URL.format(model=model), headers={"x-goog-api-key": _key()}, json=body, timeout=300)
    if r.status_code != 200:
        raise RuntimeError(f"Gemini {r.status_code}: {r.text[:800]}")
    data = r.json()
    for cand in data.get("candidates", []):
        for p in cand.get("content", {}).get("parts", []):
            if "inlineData" in p:
                return Image.open(io.BytesIO(base64.b64decode(p["inlineData"]["data"]))).convert("RGB")
    raise RuntimeError(f"No image in response: {json.dumps(data)[:800]}")
