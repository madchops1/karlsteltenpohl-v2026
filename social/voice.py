"""Speak the script and time every word, for lip motion and captions.

Backends (VOICE=... picks one), else the first configured wins:
  heygen       Your HeyGen voice clone: set HEYGEN_API_KEY and HEYGEN_VOICE_ID
               (list your clones with: .venv/bin/python voice.py heygen-voices).
               Returns word timestamps.
  elevenlabs   An ElevenLabs clone: ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID.
  qwen         Free local clone: Qwen3-TTS on Apple Silicon (tts_qwen.py, .venv-tts),
               cloned from voice-ref/karl-heygen-ref.wav + its transcript.
  say          macOS built-in TTS. Free and offline, robotic; for testing.

Both return (wav_path, words) where words is a list of
{"text", "start", "end", "line"} in seconds.
"""
import base64
import json
import os
import re
import subprocess
import urllib.error
import urllib.request
import wave
from pathlib import Path

import numpy as np

RATE = 44100
GAP = 0.22  # silence between lines (say backend)
TAIL = 1.8  # silence after the last word: room for the outro


def _to_wav(src, dst):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-ac", "1", "-ar", str(RATE), "-sample_fmt", "s16", str(dst)], check=True)


def _read(path):
    with wave.open(str(path)) as w:
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def _write(path, samples):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes((np.clip(samples, -1, 1) * 32767).astype(np.int16).tobytes())


def _trim(x, thresh=0.01):
    loud = np.where(np.abs(x) > thresh)[0]
    if not len(loud):
        return x
    a = max(loud[0] - int(0.02 * RATE), 0)
    b = min(loud[-1] + int(0.05 * RATE), len(x))
    return x[a:b]


def _spread(words, t0, t1, line):
    """Place words across [t0, t1] by length: good enough when TTS gives no timings."""
    weights = [len(w) + 2 for w in words]
    total = sum(weights)
    out, t = [], t0
    for w, k in zip(words, weights):
        d = (t1 - t0) * k / total
        out.append({"text": w, "start": round(t, 3), "end": round(t + d, 3), "line": line})
        t += d
    return out


def say(lines, workdir, voice=None, rate=None):
    voice = voice or os.environ.get("SAY_VOICE", "Ralph")
    rate = str(rate or os.environ.get("SAY_RATE", "175"))
    chunks, words, t = [], [], 0.35
    chunks.append(np.zeros(int(t * RATE), dtype=np.float32))
    for i, line in enumerate(lines):
        aiff = Path(workdir) / f"line{i:02d}.aiff"
        wav = Path(workdir) / f"line{i:02d}.wav"
        subprocess.run(["say", "-v", voice, "-r", rate, "-o", str(aiff), line], check=True)
        _to_wav(aiff, wav)
        x = _trim(_read(wav))
        d = len(x) / RATE
        words += _spread(line.split(), t, t + d, i)
        chunks += [x, np.zeros(int(GAP * RATE), dtype=np.float32)]
        t += d + GAP
        aiff.unlink()
        wav.unlink()
    chunks.append(np.zeros(int(TAIL * RATE), dtype=np.float32))
    out = Path(workdir) / "voice.wav"
    _write(out, np.concatenate(chunks))
    return out, words


def _norm(w):
    return re.sub(r"[^a-z0-9]", "", w.lower())


def _align(lines, heard, lead):
    """Give each script word the time Whisper heard it at (difflib on normalised
    tokens); words it misheard are interpolated between their neighbours."""
    import difflib
    script = [(w, i) for i, l in enumerate(lines) for w in l.split()]
    a = [_norm(w) for w, _ in script]
    b = [_norm(h["word"]) for h in heard]
    times = [None] * len(script)
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            h = heard[blk.b + k]
            times[blk.a + k] = (h["start"], h["end"])
    known = [k for k, t in enumerate(times) if t]
    end_all = heard[-1]["end"] if heard else 0.0
    for k in range(len(times)):
        if times[k]:
            continue
        prev = max([j for j in known if j < k], default=None)
        nxt = min([j for j in known if j > k], default=None)
        t0 = times[prev][1] if prev is not None else 0.0
        t1 = times[nxt][0] if nxt is not None else end_all
        span = (nxt if nxt is not None else len(times)) - (prev if prev is not None else -1)
        pos = k - (prev if prev is not None else -1)
        st = t0 + (t1 - t0) * (pos - 1) / span
        times[k] = (st, t0 + (t1 - t0) * pos / span)
    return [{"text": w, "start": round(t[0] + lead, 3), "end": round(t[1] + lead, 3), "line": i}
            for (w, i), t in zip(script, times)]


def qwen(lines, workdir):
    """Free local clone (tts_qwen.py in .venv-tts): one pass, Whisper word times."""
    here = Path(__file__).resolve().parent
    lj = Path(workdir) / "lines.json"
    lj.write_text(json.dumps(lines))
    r = subprocess.run([str(here / ".venv-tts/bin/python"), str(here / "tts_qwen.py"), str(lj), str(workdir)],
                       check=True, stdout=subprocess.PIPE, text=True)
    data = json.loads(r.stdout.strip().splitlines()[-1])
    conv = Path(workdir) / "qconv.wav"
    _to_wav(data["wav"], conv)
    lead = 0.35
    x = np.concatenate([np.zeros(int(lead * RATE), np.float32), _read(conv), np.zeros(int(TAIL * RATE), np.float32)])
    out = Path(workdir) / "voice.wav"
    _write(out, x)
    conv.unlink()
    return out, _align(lines, data["words"], lead)


def elevenlabs(lines, workdir):
    key = os.environ["ELEVENLABS_API_KEY"]
    voice = os.environ["ELEVENLABS_VOICE_ID"]
    text = " ".join(lines)
    body = json.dumps({
        "text": text,
        "model_id": os.environ.get("ELEVENLABS_MODEL", "eleven_multilingual_v2"),
        "voice_settings": {"stability": 0.45, "similarity_boost": 0.85, "style": 0.15},
    }).encode()
    req = urllib.request.Request(
        f"https://api.elevenlabs.io/v1/text-to-speech/{voice}/with-timestamps",
        data=body,
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.load(r)
    mp3 = Path(workdir) / "voice.mp3"
    mp3.write_bytes(base64.b64decode(data["audio_base64"]))
    raw = Path(workdir) / "voice_raw.wav"
    _to_wav(mp3, raw)
    lead = 0.35
    x = np.concatenate([np.zeros(int(lead * RATE), np.float32), _read(raw), np.zeros(int(TAIL * RATE), np.float32)])
    out = Path(workdir) / "voice.wav"
    _write(out, x)
    raw.unlink()

    al = data.get("normalized_alignment") or data["alignment"]
    chars, starts, ends = al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
    # Map each character back to its line, then group characters into words.
    line_of = []
    for i, line in enumerate(lines):
        line_of += [i] * len(line) + ([i] if i < len(lines) - 1 else [])
    words, cur = [], None
    for j, c in enumerate(chars):
        if c.isspace():
            cur = None
            continue
        if cur is None:
            cur = {"text": "", "start": starts[j] + lead, "end": ends[j] + lead, "line": line_of[min(j, len(line_of) - 1)]}
            words.append(cur)
        cur["text"] += c
        cur["end"] = ends[j] + lead
    return out, words


HEYGEN = "https://api.heygen.com"


def _heygen(path, body=None):
    req = urllib.request.Request(
        HEYGEN + path,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"X-Api-Key": os.environ["HEYGEN_API_KEY"], "Content-Type": "application/json", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"HeyGen {path} -> {e.code}: {e.read().decode(errors='replace')[:600]}") from None


def heygen_voices():
    """Your workspace's own voices (clones), with mode and status."""
    out, token = [], None
    while True:
        q = "?type=private&limit=50" + (f"&token={token}" if token else "")
        r = _heygen("/v3/models/audio/voices" + q)
        d = r.get("data", r)
        items = d.get("voices") or d.get("items") or (d if isinstance(d, list) else [])
        out += items
        token = d.get("next_token") if isinstance(d, dict) else None
        if not (isinstance(d, dict) and d.get("has_more") and token):
            return out


def heygen(lines, workdir):
    text = " ".join(lines)
    body = {"voice_id": os.environ["HEYGEN_VOICE_ID"], "text": text, "language": "en", "with_timestamps": True}
    if os.environ.get("HEYGEN_SPEED"):
        body["speed"] = float(os.environ["HEYGEN_SPEED"])
    d = _heygen("/v3/models/audio/tts", body)["data"]
    raw = Path(workdir) / "voice_heygen.wav"
    urllib.request.urlretrieve(d["audio_url"], raw)  # the URL expires; keep our own copy
    conv = Path(workdir) / "voice_raw.wav"
    _to_wav(raw, conv)
    lead = 0.35
    x = np.concatenate([np.zeros(int(lead * RATE), np.float32), _read(conv), np.zeros(int(TAIL * RATE), np.float32)])
    out = Path(workdir) / "voice.wav"
    _write(out, x)
    conv.unlink()

    # Word timings from HeyGen, assigned back to script lines by word count.
    hw = [w for w in d.get("original_words") or [] if w.get("text", "").strip()]
    counts = [len(l.split()) for l in lines]
    if len(hw) == sum(counts):
        words, k = [], 0
        for i, n in enumerate(counts):
            for w in hw[k:k + n]:
                words.append({"text": w["text"].strip(), "start": w["start_time"] + lead, "end": w["end_time"] + lead, "line": i})
            k += n
        return out, words
    # Fallback: spread each line's words over its share of the audio.
    total = sum(len(l) for l in lines)
    words, t, dur = [], lead, d["duration"]
    for i, l in enumerate(lines):
        span = dur * len(l) / total
        words += _spread(l.split(), t, t + span, i)
        t += span
    return out, words


def speak(lines, workdir):
    """VOICE=qwen|heygen|elevenlabs|say picks one; otherwise the first configured."""
    here = Path(__file__).resolve().parent
    pick = os.environ.get("VOICE")
    if pick:
        return {"qwen": qwen, "heygen": heygen, "elevenlabs": elevenlabs, "say": say}[pick](lines, workdir)
    if os.environ.get("HEYGEN_API_KEY") and os.environ.get("HEYGEN_VOICE_ID"):
        return heygen(lines, workdir)
    if os.environ.get("ELEVENLABS_API_KEY") and os.environ.get("ELEVENLABS_VOICE_ID"):
        return elevenlabs(lines, workdir)
    if (here / ".venv-tts/bin/python").exists() and (here / "voice-ref/karl-heygen-ref.wav").exists():
        return qwen(lines, workdir)
    return say(lines, workdir)


def envelope(wav_path, fps):
    """Mouth openness per video frame, 0..1, from the voice's loudness."""
    x = _read(wav_path)
    hop = RATE / fps
    n = int(len(x) / hop) + 1
    env = np.zeros(n, dtype=np.float32)
    win = int(RATE * 0.04)
    for i in range(n):
        a = int(i * hop)
        seg = x[a:a + win]
        env[i] = np.sqrt(np.mean(seg ** 2)) if len(seg) else 0
    ref = np.percentile(env[env > 0.005], 90) if np.any(env > 0.005) else 1
    env = np.clip((env - 0.012) / max(ref - 0.012, 1e-4), 0, 1)
    # Snappy open, softer close, like a jaw.
    out = np.zeros_like(env)
    for i in range(n):
        prev = out[i - 1] if i else 0
        out[i] = env[i] if env[i] > prev else prev * 0.55 + env[i] * 0.45
    return out


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["heygen-voices"]:
        for v in heygen_voices():
            print(f"{v.get('voice_id')}  {v.get('mode', ''):12} {v.get('status', ''):8} {v.get('name', '')}")
