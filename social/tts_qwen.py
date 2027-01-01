"""Free, local voice clone: Qwen3-TTS (Base) on Apple Silicon through mlx-audio.

Runs in its own venv (.venv-tts, Python 3.11); voice.py calls it as a
subprocess. The whole script is spoken in one pass, so the model carries the
rhythm from sentence to sentence (separately spoken lines sound stitched), then
Whisper times every word for captions and lip motion.

  .venv-tts/bin/python tts_qwen.py lines.json outdir

Prints JSON: {"wav": path, "words": [{"word", "start", "end"}, ...]}.
The reference voice is voice-ref/<name>.wav with its exact transcript in
voice-ref/<name>.txt (QWEN_REF, default karl-heygen-ref).
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from mlx_audio.stt.utils import load_model as load_stt
from mlx_audio.tts.utils import load_model

ROOT = Path(__file__).resolve().parent
MODEL = os.environ.get("QWEN_MODEL", "mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16")
STT = os.environ.get("QWEN_STT", "mlx-community/whisper-large-v3-turbo")
REF = ROOT / "voice-ref" / os.environ.get("QWEN_REF", "karl-heygen-ref")


def main():
    lines = json.loads(Path(sys.argv[1]).read_text())
    out = Path(sys.argv[2])
    model = load_model(MODEL)
    ref_text = REF.with_suffix(".txt").read_text().strip()
    sr = getattr(model, "sample_rate", 24000)
    text = " ".join(l.strip() for l in lines)
    res = list(model.generate(text=text, ref_audio=str(REF.with_suffix(".wav")), ref_text=ref_text, language="English"))
    audio = np.concatenate([np.array(r.audio) for r in res])
    wav = out / "qwen.wav"
    sf.write(wav, audio, sr)
    del model

    stt = load_stt(STT)
    r = stt.generate(str(wav), word_timestamps=True, language="en")
    words = [{"word": w["word"].strip(), "start": float(w["start"]), "end": float(w["end"])}
             for seg in r.segments for w in seg.get("words", []) if w["word"].strip()]
    print(json.dumps({"wav": str(wav), "words": words}))


if __name__ == "__main__":
    main()
