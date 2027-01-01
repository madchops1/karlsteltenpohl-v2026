"""Face mesh landmarks for pose images. Runs in .venv-face (mediapipe tasks).

    .venv-face/bin/python face_landmarks.py a.png b.png
prints {"a.png": [[x, y, z], ...478 points in image pixels], ...}; a file with no
face maps to null. Model: models/face_landmarker.task (see README).
"""
import json
import sys
from pathlib import Path

import mediapipe as mp
import numpy as np
from PIL import Image
from mediapipe.tasks.python import BaseOptions, vision

MODEL = Path(__file__).parent / "models" / "face_landmarker.task"
opts = vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=str(MODEL)), num_faces=1,
                                    min_face_detection_confidence=0.3)
out = {}
with vision.FaceLandmarker.create_from_options(opts) as fl:
    for f in sys.argv[1:]:
        im = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(np.asarray(Image.open(f).convert("RGB"))))
        w, h = im.width, im.height
        r = fl.detect(im)
        if not r.face_landmarks:
            out[f] = None
            continue
        out[f] = [[p.x * w, p.y * h, p.z * w] for p in r.face_landmarks[0]]
print(json.dumps(out))
