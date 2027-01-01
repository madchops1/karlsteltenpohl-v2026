"""Write the day's brief: a new setting, a new cast, and what Robot & Puppy wear there.

Uses a free text model on Cloudflare Workers AI. Avoids every setting and character
type in out/history.json so each day is new.
"""
import json
import re

import httpx

from cfimage import _creds

MODEL = "@cf/openai/gpt-oss-120b"

SYSTEM = """You plan one daily seek-and-find puzzle page for the Instagram account @robotandpuppy, drawn in the style of the Robot and Puppy coloring books: black ink line art with hatching. Each day is a brand-new, weird, funny setting packed with hundreds of tiny characters, and readers hunt for Robot and Puppy hidden in the crowd.

Robot: a white box-headed robot with square eyes, a toothy grin, a square body and ribbed hose arms and legs. Puppy: a scruffy white puppy with floppy ears. Each day they are dressed or equipped to fit the setting (for example scuba masks underwater, party hats on New Year's Eve), but they always stay recognisable.

Reply with JSON only, no prose, matching this shape:
{
  "setting": "short name of the setting, 2-5 words",
  "title": "the post title, 2-6 words, fun",
  "blurb": "one funny sentence about the scene, under 110 characters",
  "scene": "a vivid 60-110 word description of the place, for an illustrator: a sprawling ground-level place seen from above that fills the whole page, made of many small zones, stalls, paths and props side by side; no single giant centerpiece, no domes, no sky; no people in this part",
  "cast": ["16 to 22 kinds of character for the crowd, 1-4 words each, all different, a mix of people, creatures and absurd things, all fitting the setting"],
  "gags": ["8 to 12 tiny funny moments happening in the crowd, 3-9 words each"],
  "robot_look": "a hat or headgear plus a held prop that fit the setting, 4-12 words; NEVER clothing, costumes or anything covering his body, which always stays bare",
  "puppy_look": "a small hat, collar or accessory, or what Puppy is doing, that fits the setting, 4-12 words",
  "robot_color": "the paint color of Robot's box head and body today, taken from the setting's own palette so he blends into the crowd, 2-4 words; NEVER white or grey",
  "puppy_color": "Puppy's fur color today, taken from the setting's palette so he blends in, 2-5 words; NEVER white, cream or off-white",
  "pose": "what Robot and Puppy are doing together, a lively full-body action that fits the setting and is different every day (never just standing side by side), with the two of them right next to each other or touching, 8-20 words",
  "caption": "an Instagram caption of 2-3 short sentences inviting people to find Robot and Puppy, with one fitting emoji; no hashtags"
}

Rules: never reuse a setting or character type listed as already used. No real people, brands or copyrighted characters. Keep it kid-friendly. The cast must never include robots or dogs (Robot and Puppy must be the only ones)."""


def _run(messages):
    acct, token = _creds()
    url = f"https://api.cloudflare.com/client/v4/accounts/{acct}/ai/run/{MODEL}"
    r = httpx.post(url, headers={"Authorization": f"Bearer {token}"},
                   json={"input": messages, "reasoning": {"effort": "medium"}}, timeout=180)
    if r.status_code != 200:
        raise RuntimeError(f"Cloudflare {r.status_code}: {r.text[:600]}")
    j = r.json()
    res = j.get("result", j)
    if isinstance(res, dict) and res.get("response"):
        return res["response"]
    texts = []
    for item in res.get("output", []):
        for c in item.get("content", []) or []:
            if c.get("type") in ("output_text", "text"):
                texts.append(c.get("text", ""))
    if not texts:
        raise RuntimeError(f"No text in response: {json.dumps(j)[:600]}")
    return "".join(texts)


def write(history, date, override=None):
    used_settings = [h["setting"] for h in history]
    used_cast = sorted({c.lower() for h in history for c in h.get("cast", [])})
    ask = f"Today is {date.isoformat()}."
    if (date.month, date.day) == (12, 31):
        ask += " It is New Year's Eve, so make the setting a New Year's Eve party somewhere absurd."
    if override:
        ask += f" Today's setting must be: {override}."
    ask += f"\nSettings already used: {json.dumps(used_settings)}\nCharacter types already used: {json.dumps(used_cast)}"
    for attempt in range(3):
        text = _run([{"role": "system", "content": SYSTEM}, {"role": "user", "content": ask}])
        m = re.search(r"\{.*\}", text, re.S)
        try:
            b = json.loads(m.group(0))
            assert b["scene"] and len(b["cast"]) >= 10 and b["robot_look"] and b["puppy_look"]
            b["cast"] = [c for c in b["cast"] if not re.search(r"robot|dog|pup", c, re.I)
                         and c.lower() not in used_cast]
            return b
        except Exception as e:
            err = e
    raise RuntimeError(f"brief came back unusable: {err}")


if __name__ == "__main__":
    import datetime as dt
    print(json.dumps(write([], dt.date.today()), indent=2))
