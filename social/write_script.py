"""Write one short's script with Claude: spoken lines, on-screen title, post copy.

Reads about.md (the only facts it may state about Karl), takes the next topic
from topics.md, and avoids repeating anything in out/history.json.
"""
import json
import re
from pathlib import Path

import anthropic

import brand

MODEL = "claude-opus-5-5"

SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["topic", "title", "screen_title", "lines", "description", "tags", "x_post"],
    "properties": {
        "topic": {"type": "string"},
        "title": {"type": "string", "description": "YouTube title, under 70 characters, no hashtags"},
        "screen_title": {"type": "string", "description": "2 to 6 words shown above the portrait, lowercase like a shell command or path"},
        "lines": {
            "type": "array",
            "description": "The spoken script, one sentence per item, 4 to 7 sentences and 55 to 85 words in total",
            "items": {"type": "string"},
        },
        "description": {"type": "string", "description": "YouTube description: 2-3 sentences, then a blank line and 'More: https://karlsteltenpohl.com'"},
        "tags": {"type": "array", "items": {"type": "string"}, "description": "5 to 10 YouTube tags"},
        "x_post": {"type": "string", "description": "Post text for X, under 240 characters: the core idea as a standalone thought. No URLs or links (they cost extra to post), at most one hashtag"},
    },
}

SYSTEM = """You write daily YouTube Shorts for Karl Steltenpohl, a software engineer and Director of Engineering. The channel covers: the craft of engineering, leading and managing an engineering team, building and running SaaS, engineering achievements and lessons from his own work, the state of the industry today, technical deep dives, and AI for builders. In each short an ASCII-art version of Karl speaks straight to camera, in his voice, first person.

Purpose: the channel builds Karl's reputation as an engineer with over 20 years of experience. Say "over 20 years" (spoken: "over twenty years"), never "since 2006". Every short should leave the viewer thinking "this person has done the work and thinks clearly about it". The subject is the expertise: lessons, judgment, how things work, how teams work. It is not marketing. Karl's own products and projects (VISUALZ, CVJ-1, Realtime Fetch and the rest) may appear only briefly as evidence for a lesson, never as the subject or with a pitch, and at most rarely.

Voice: thoughtful, calm and intellectually serious, the way a long-form interviewer who loves ideas talks: curious, earnest, precise, unhurried. Treat the viewer as smart. Reason from first principles, name the real tradeoff, and connect the technical to the human: craft, judgment, the people on the team, why the work matters. Warmth over snark. No hype words (game-changer, revolutionary, unlock, supercharge), no clickbait, no "in today's video", no begging for likes or follows. This is Karl's own voice: never imitate any other creator's catchphrases or sign-offs.

Shape: one idea per short, said simply. Open with a precise, interesting claim or question that earns the next three seconds on its own. Then give at most two supporting points, with one concrete example, mechanism or tradeoff, and the "why" underneath. Never a list of three or more things. Cut every sentence that isn't load-bearing; if a line could be deleted without losing the idea, delete it. Close on a line that leaves the viewer thinking; it may be a genuine open question. About 25 seconds spoken.

Cadence: write for the ear. Vary sentence length: a short line after a long one lands. Let the turn of the idea sit on its own short sentence. Avoid stacked clauses and parentheticals that make a voice rush.

Facts: you may state facts about Karl only from the facts file below. Never invent personal anecdotes, metrics, employers, clients or results. General technical claims must be accurate and current; when unsure, say less.

Spoken text: write it for text-to-speech. Spell things the way they are said ("A P I" is fine as "API"; write "dot com" only if it is spoken). No markdown, emoji, URLs or code symbols in the spoken lines."""


def next_topic(topics_path, history):
    used = {h.get("topic", "").strip().lower() for h in history}
    in_queue = False
    for line in Path(topics_path).read_text().splitlines():
        if line.strip().lower().startswith("## queue"):
            in_queue = True
            continue
        if in_queue and line.startswith("## "):
            break
        m = re.match(r"\s*-\s+(.*\S)", line)
        if in_queue and m and m.group(1).strip().lower() not in used:
            return m.group(1).strip()
    return None


def write(history, topic=None):
    about = (brand.ROOT / "about.md").read_text()
    topic = topic or next_topic(brand.ROOT / "topics.md", history)
    recent = "\n".join(f"- {h['topic']}: {h['title']}" for h in history[-40:]) or "(none yet)"
    ask = (
        f"Write today's short about: {topic}\n\nKeep the topic string exactly as given."
        if topic
        else "The topic queue is empty. Pick a fresh topic from a pillar that has not been used in the last few shorts, one that fits Karl's experience and matters to engineers today, and write today's short about it."
    )
    user = f"<facts>\n{about}\n</facts>\n\n<already_posted>\n{recent}\n</already_posted>\n\n{ask}"

    client = anthropic.Anthropic()
    resp = client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        messages=[{"role": "user", "content": user}],
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": SCHEMA}},
        betas=["server-side-fallback-2026-07-01"],
        extra_body={"fallbacks": "default"},
    )
    if resp.stop_reason == "refusal":
        raise RuntimeError(f"script request declined: {getattr(resp, 'stop_details', None)}")
    if resp.stop_reason == "max_tokens":
        raise RuntimeError("script request hit max_tokens")
    text = "".join(b.text for b in resp.content if b.type == "text")
    script = json.loads(text)
    if not script.get("lines"):
        raise RuntimeError("script came back with no lines")
    return script


if __name__ == "__main__":
    import sys
    hist_path = brand.ROOT / "out/history.json"
    history = json.loads(hist_path.read_text()) if hist_path.exists() else []
    print(json.dumps(write(history, " ".join(sys.argv[1:]) or None), indent=2))
