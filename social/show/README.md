# FRAME RATE — the show

Working title. Alternatives if it's taken or doesn't fit: *Tick Rate*, *Root Access*, *Render Budget*.
Check YouTube, Spotify and Apple Podcasts for conflicts before the first upload.

**One line:** Long conversations about engineering, systems, AI and the machinery underneath
everything, from someone who has been building software for over 20 years.

**Why "Frame Rate":** every system runs on a budget. A game has 16 milliseconds to draw a frame, a
team has two weeks to close a sprint, a company has a monthly bill for its models, and maybe the
universe has a smallest tick of time. The show is about what gets rendered, what gets skipped,
and who decides.

## The show

- **Host:** Karl Steltenpohl. Solo by default; guests and co-hosts (the 6 PM crew) join any segment.
- **Cadence:** one episode a week. The week's daily shorts tee it up; clips from the episode feed the
  next week's shorts.
- **Length:** 35 to 50 minutes. Long enough to think out loud, short enough to finish on a commute.
- **Tone:** calm, curious, first principles. Say "I don't know" out loud. Steelman the other side.
  Specific beats general: a real number, a real bug, a real decision. No hype, no outrage bait.
- **What it isn't:** politics, culture-war takes or gossip. Off-topic is fine when it's a system
  (economics, energy, physics, biology) looked at the way an engineer looks at one.

## Segments (same order every week)

| # | Segment | Length | What it is |
|---|---------|--------|------------|
| 0 | **Cold open** | 0:45–1:30 | The single best idea of the episode, no context, straight in. |
| 1 | **Boot** | 1–2 min | Theme music, who I am (one line), what this episode is about. |
| 2 | **Changelog** | 6–10 min | What I shipped, broke or changed my mind about this week. Real engineering, real team. |
| 3 | **Deep Dive** | 12–20 min | One technical idea, taken all the way down. The spine of the episode. |
| 4 | **The Bill** | 8–12 min | The economics of tech: what things cost, who pays, where the market is going. |
| 5 | **Root Access** | 5–10 min | The big question: consciousness, physics, AI autonomy. Thought experiments, clearly labelled. |
| 6 | **Homework** | 1–2 min | One thing to try this week. Followed up at the top of the next episode. |
| 7 | **Shutdown** | 0:30 | Next week, where to send topics, karlsteltenpohl.com. |

A theme runs through all of it (episode 1: *budgets*). The theme is what makes it an episode
instead of a list of topics.

## The week

| Day | What happens |
|-----|--------------|
| Mon–Thu | Drop anything into `episodes/NNN-slug/inbox/`: meeting transcripts, voice memos, links, screenshots, notes. Say "add to the show" and it gets folded into `notes.md`. |
| Thu | Pick the theme and the Deep Dive. Outline the script from `TEMPLATE/script.md`. |
| Fri | Tighten the script, clear every `[CHECK]`, fill every `[STORY]`. |
| Sat/Sun | Record. Mark the timestamps of clip-worthy moments. |
| Following week | The episode goes out; `[CLIP]` moments become shorts. |

## Script conventions

- Written word for word: the cold open, Boot, segment openers, transitions and Shutdown. Those need
  to be tight.
- Everything else is **beats**: the point, the key line, the example. Talk it, don't read it.
- `[STORY: …]` — a slot for your own experience. Only you can fill it; the script never makes up
  your past.
- `[CHECK]` — a fact to verify before recording.
- `[CLIP]` — a moment built to stand alone as a short.
- Facts about Karl come from `../about.md` only. Inbox material names teammates and internal work:
  never say names, ticket numbers or the company's internal details on air without asking them.

Inbox folders are gitignored (transcripts are private); notes and scripts are not.
