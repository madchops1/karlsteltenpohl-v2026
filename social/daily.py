"""Make today's short and (optionally) publish it.

  .venv/bin/python daily.py                    # write, voice, render; no upload
  .venv/bin/python daily.py --youtube          # ...and upload to YouTube (private)
  .venv/bin/python daily.py --youtube --public # ...as public (needs an audited API project)
  .venv/bin/python daily.py --youtube --x      # ...and post to X
  .venv/bin/python daily.py --script my.json   # use a hand-written script
  .venv/bin/python daily.py --topic "..."      # override the queue for today

Everything for a day lands in out/YYYY-MM-DD/: script.json, voice.wav,
short.mp4, result.json. Re-running a day reuses what is already there and never
posts the same day twice to the same platform.
"""
import argparse
import datetime as dt
import json
import shutil
import sys
from pathlib import Path

import brand
import render
import voice

OUT = brand.ROOT / "out"
HISTORY = OUT / "history.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--date", default=dt.date.today().isoformat())
    ap.add_argument("--script")
    ap.add_argument("--topic")
    ap.add_argument("--youtube", action="store_true")
    ap.add_argument("--x", action="store_true")
    ap.add_argument("--public", action="store_true")
    ap.add_argument("--rerender", action="store_true")
    ap.add_argument("--keep-voice", action="store_true", help="with --rerender, reuse the day's voice.wav")
    a = ap.parse_args()

    day = OUT / a.date
    day.mkdir(parents=True, exist_ok=True)
    history = json.loads(HISTORY.read_text()) if HISTORY.exists() else []
    result_path = day / "result.json"
    result = json.loads(result_path.read_text()) if result_path.exists() else {"date": a.date}

    script_path = day / "script.json"
    if a.script and Path(a.script).resolve() != script_path.resolve():
        shutil.copy(a.script, script_path)
    if not script_path.exists():
        import write_script
        print("writing script…")
        script_path.write_text(json.dumps(write_script.write(history, a.topic), indent=2))
    script = json.loads(script_path.read_text())
    print(f"topic: {script['topic']}\ntitle: {script['title']}")

    video = day / "short.mp4"
    if a.rerender or not video.exists():
        if a.keep_voice and (day / "voice.wav").exists() and (day / "words.json").exists():
            wav, words = day / "voice.wav", json.loads((day / "words.json").read_text())
        else:
            print("voicing…")
            wav, words = voice.speak(script["lines"], day)
            (day / "words.json").write_text(json.dumps(words))
        import poses
        names = poses.plan(a.date, len(script["lines"]))
        lib = poses.load()["poses"]
        result["poses"] = names
        print("poses:", " → ".join(names))
        print("rendering…")
        render.render(script, wav, words, video, a.date, [lib[n] for n in names])
    print(f"video: {video}")

    if a.youtube and "youtube" not in result:
        import publish_youtube
        print("uploading to YouTube…")
        result["youtube"] = publish_youtube.upload(video, script["title"], script["description"], script["tags"],
                                                   "public" if a.public else "private")
        print(result["youtube"]["url"])
    if a.x and "x" not in result:
        import publish_x
        print("posting to X…")
        result["x"] = publish_x.post(script["x_post"], video)
        print(result["x"]["url"])
    result_path.write_text(json.dumps(result, indent=2))

    if not any(h.get("date") == a.date for h in history):
        history.append({"date": a.date, "topic": script["topic"], "title": script["title"]})
        HISTORY.write_text(json.dumps(history, indent=2))


if __name__ == "__main__":
    sys.exit(main())
