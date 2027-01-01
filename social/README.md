# social/: one short a day

An ASCII Karl, rendered from the site portrait in the site's phosphor
terminal look, says a script Claude writes, then posts to YouTube and X.

```
topics.md + about.md ──► write_script.py (Claude) ──► script.json
                                                        │
                              voice.py (say | ElevenLabs clone) ──► voice.wav + word timings
                                                        │
                       render.py + ascii_me.py (1080x1920, 30fps) ──► short.mp4
                                                        │
                         publish_youtube.py / publish_x.py ──► result.json
```

## Setup

```sh
cd social
python3 -m venv .venv && .venv/bin/pip install anthropic pillow numpy
mkdir -p secrets
```

`secrets/env` (loaded by `run_daily.sh`; never committed):

```sh
ANTHROPIC_API_KEY=...
# Your voice (HeyGen clone; find the id with: .venv/bin/python voice.py heygen-voices):
HEYGEN_API_KEY=...
HEYGEN_VOICE_ID=...
# Or an ElevenLabs clone instead:
ELEVENLABS_API_KEY=...
ELEVENLABS_VOICE_ID=...
# What the daily run publishes to (default --youtube):
PUBLISH="--youtube"
```

Then sign in once per platform (opens a browser): `publish_youtube.py auth`,
`publish_x.py auth`. Each file's header lists the developer-console steps.

## Daily use

```sh
.venv/bin/python daily.py                       # make today's short, no upload
.venv/bin/python daily.py --youtube             # + upload to YouTube (private)
.venv/bin/python daily.py --youtube --x         # + post to X
```

Schedule it (9:00 every day, while the Mac is awake):

```sh
cp com.karlsteltenpohl.shorts.plist ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.karlsteltenpohl.shorts.plist
```

## Editing what gets said

- `topics.md`: the queue, one `[pillar] topic` per line, used top-down.
- `about.md`: the only facts the writer may state about Karl.
- The voice and shape rules are the `SYSTEM` prompt in `write_script.py`.

## Profiles

`banners.py` writes the YouTube banner, X header and an ASCII avatar to
`out/brand/`; `profiles.md` has the bio copy for each platform.
`publish_youtube.update_channel(description=..., banner_path=...)` can apply
the YouTube ones through the API.

## Poses

ASCII Karl rotates through a library of poses in `poses/`, redrawn from the site
portrait by Cloudflare Workers AI (FLUX.2 [dev], credentials in `secrets/cloudflare.json`).

    .venv/bin/python poses.py generate [name ...]  # (re)draw poses from PROMPTS
    .venv/bin/python poses.py calibrate             # landmark every pose -> poses/poses.json
    .venv/bin/python poses.py sheet                 # out/poses-sheet.jpg
    .venv/bin/python poses.py plan 2027-01-05 5     # pose per line for a date

Calibration needs a face-landmark venv once:

    uv venv .venv-face -p 3.11 && uv pip install -p .venv-face/bin/python mediapipe pillow
    curl -sSL -o models/face_landmarker.task https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task

Edit `"approved"` in `poses/poses.json` to choose what rotates. Each day opens on
the next approved pose; two others cut in at sentence breaks with a glitch wipe, and
the short ends on the pose it opened with. `daily.py --rerender --keep-voice`
re-renders a day without re-voicing.
