# [SHOW NAME] — Episode 001: [TITLE]

Topic script, not the final wording: talk from it. The recording transcript becomes the
final (`transcript.md`); titles, descriptions and clips come from that.

Theme: **budgets.** Every system, from a game engine to a team to a company to maybe the universe,
runs on a fixed budget, and the interesting decisions are about where not to spend it.
Target: ~40 min · Sources: `inbox/2026-12-31-tech-stand.md`, `../../../about.md`

---

## 0. Cold open (drafted, ~1 min)  [CLIP]

> There's a number in physics called the Planck time. It's about five times ten to the minus
> forty-four seconds. It's the shortest slice of time our physics can say anything about.
>
> Nobody knows whether time actually ticks at that scale. But play with it for a second. If it did,
> that's a frame rate. Something like ten to the forty-three frames a second.
>
> I've spent a lot of my career writing software that has to draw a frame sixty times a second,
> and the one thing that work teaches you is that nothing gets rendered for free. Something decides
> what's worth drawing.
>
> So if the universe has a frame rate… what's doing the rendering?
>
> *(beat)*
>
> This is [SHOW NAME].

*[Theme in]*

---

## 1. Boot (drafted, ~2 min)

> Hey, I'm Karl Steltenpohl. I've been building software for over twenty years: festival sites
> that had to survive launch day, a real-time visuals engine for live shows, and these days I lead
> an engineering team building with AI every single day.
>
> This is the first episode of a weekly show about engineering, systems, AI, music, and the
> machinery underneath all of it. Some weeks that's code. Some weeks it's sound and light, or
> economics, or physics. It's always going to be about how things actually work.
>
> Every episode has the same shape. I'll start with the Changelog: what I shipped or broke this
> week. Then a Deep Dive on one idea. Then The Bill, where we talk about what all this costs.
> Then Root Access, the big question. And I'll leave you with some homework.
>
> This week's theme is budgets. A game has about sixteen milliseconds to draw a frame. My team had
> two weeks to close a sprint. You have a monthly bill for AI. And maybe the universe has a
> smallest tick of time. Same problem every time: a fixed budget, and you have to decide what to
> skip.
>
> Let's start with what I broke.

---

## 2. Changelog: twelve releases in one sprint (~8 min)

**Opener (drafted):**
> Our last sprint was planned for two weeks. By the end of it we'd shipped twelve releases, we were
> heading for fourteen, and the sprint still wasn't closed.

**Beats:**
- That sounds like a good problem. It isn't. The board stopped meaning anything. Tickets sat in
  "review" while the code was already live. Nobody could look at the board and tell you the truth.
- The diagnosis: the work had gotten faster than the process built to contain it. AI did that. A
  developer plus a good model finishes things before the ceremony around them catches up.
- **Decision 1: smaller boards, continuous releases.** Each feature ships when it's done, not when
  the two weeks are up. Version numbers come straight from the branch prefixes, feature and bug,
  so nobody hand-numbers a release.
- **Decision 2: loosen code review, tighten planning.** Review was the bottleneck. So the bar moved
  earlier: if you're going to move fast without deep planning, own getting it right. Review stops
  being the gate and becomes the safety net.
- **The pipeline does the remembering.** Before a deploy, the AI in the release flow checks for the
  boring mismatches humans miss: a branch with no ticket, a ticket with no branch, tests that pass
  on development but differ on staging. It takes the database backups, runs the restores and
  triggers the pipelines, development to staging to production.
- **One night, one empty queue.** [STORY: the night you cleared the whole review backlog by letting
  the model make most of the calls. What did you still decide yourself? What surprised you? Where
  did you overrule it?] Key line: *"The model made the calls. I decided which calls were allowed to
  be made without me."*
- **Story points.** We're letting the model point the unpointed tickets. Honest question: what were
  story points ever for? They were a way to budget attention. If estimating costs more than it
  tells you, stop paying for it.
- **Small, real example.** A migration broke because it ran outside the app, in a plain node
  process, and half the models were written with ES imports instead of require. Nothing profound,
  but it's the theme in miniature: code that works inside the budget of one context and fails
  outside it.
- **The rule I'd give any lead:** if a tool integration has no end-to-end test, it isn't done. It's
  a demo.

**Transition (drafted):**
> All of that is about a budget: hours in a sprint, attention in a review. But the purest version
> of that problem I know isn't in a sprint. It's in a game engine.

---

## 3. Deep Dive: the frame budget (~15 min)

**Opener (drafted):**
> At sixty frames a second, a game gets sixteen point seven milliseconds to do everything: read
> your input, move every object, run the physics, light the scene, and draw it. Miss that budget
> and you feel it right away as a stutter. So games are the best teachers I know for one skill:
> deciding where not to spend.

**Beats:**
- **The budget, in numbers.** 60 fps = 16.7 ms. 120 fps = 8.3 ms. VR wants 90 or more. The budget
  is split between the CPU (game logic, physics, telling the GPU what to draw) and the GPU
  (vertices, pixels, shaders). Either one can be the bottleneck, and the fix is different for each.
- **What it costs to draw.** Object count, draw calls, vertex and polygon counts, texture memory,
  overdraw. Every one is a line item.
- **The forest trick.** [CLIP] In most open-world games the distant forest isn't made of trees. It's
  made of pictures of trees: impostors. A tree is rendered ahead of time from a few angles, and
  past a certain distance the engine swaps the 3D model for a flat card facing the camera. Up
  close you get real geometry. Far away, nobody can tell. That's level of detail: spend the budget
  where the eye is.
- **Other "cheats" that are actually engineering:** frustum culling (don't draw what's behind the
  camera), occlusion culling (don't draw what's behind a wall), mipmaps, baked lighting. The
  pattern is the same every time: precompute what you can, skip what nobody can see.
- **Where I learned this.** VISUALZ, my real-time visuals engine for live shows: [STORY: a moment
  the frame budget bit you live, in front of a crowd. What did you cut to hold frame rate?]
- **The same problem on the web.** At Superfly we built festival sites for launch day. [STORY:
  what broke first, or what you precomputed, when the lineup dropped.] A web request has a budget
  too; we just call it latency, and p99 is our dropped frame.
- **What AI changed.** Shaders, physics and GPU work used to take weeks of trial and error. Now a
  model gets you a working shader in minutes. Honest take: that makes the fundamentals matter more,
  not less, because you still have to know why it's slow.
- **Why every engineer should build a game once,** even if you only ship web apps. It's the only
  environment where the budget is visible sixty times a second.

**Transition (drafted):**
> A frame has a budget measured in milliseconds. This year, the budget that changed the most for
> engineers wasn't time. It was money: specifically, what it costs to think with a machine.

---

## 4. The Bill: local models vs. the subscription (~10 min)

**Opener (drafted):**
> Right now a lot of us pay a monthly subscription to rent intelligence. And every few months an
> open model shows up that you can download and run at home. So: should you? And what happens to
> the subscription business when you can?

**Beats:**
- **What "running it locally" actually takes.** Rule of thumb: a model's memory footprint is
  roughly its parameter count times the bytes per parameter. A 70-billion-parameter model at 4-bit
  is around 35 to 40 gigabytes before you add context. The biggest open models need hundreds of
  gigabytes, [CHECK: the ~430 GB Nvidia model from the inbox, its name and size] which means
  serious RAM or GPU memory, not just disk.
- **The power bill is the new subscription.** Do the math on air: watts × hours × your rate.
  Example: a 500-watt rig working 8 hours a day is 4 kWh a day, about 120 kWh a month. At
  [CHECK: your electricity rate] that's about [FILL] a month, plus the hardware. Then compare that
  to the subscription.
- **Why the subscription still wins, for now.** The vendors price it under what local hardware plus
  power would cost you, and they give you the frontier model, not last year's. It lasts as long
  as the frontier is worth paying for.
- **Where it breaks.** When an open model plus a good local harness is good enough at coding, a lot
  of developers stop paying, except for research and the truly hard problems. Coding is the
  workload where "better" is still worth money, so it's the last one to go local.
- **Niching down.** A friend made a point on our call that I keep thinking about: one of the big
  labs won developers by getting very good at one thing, code, instead of trying to be everything.
  That's a lesson for any SaaS, not just AI.
- **Infrastructure swallows features.** The hosts are well placed here. This week I used
  Cloudflare's image model to redraw my own portrait into ten poses for the shorts on this channel:
  one API call each, no GPU of my own. When your host can do it, a lot of standalone AI products
  become a feature.
- **Will it keep getting cheaper?** Competition and copying push prices down. But GPUs are physical,
  and supply limits can push them up. The honest answer is that both forces are real, and the
  price you pay depends on which one is winning that quarter.

**Transition (drafted):**
> So far everything has had a budget we can measure: milliseconds, releases, kilowatt-hours. For
> the last part I want to ask about a budget nobody can measure.

---

## 5. Root Access: does experience have a frame rate? (~7 min)

**Opener (drafted):**
> Back to the cold open. This part is a thought experiment, not physics, and I'll be clear about
> which is which.

**Beats:**
- **The fact.** Planck time ≈ 5.39 × 10⁻⁴⁴ s. Below it, our current theories stop making sense. That
  is not the same as time being proven to tick, and I want to say that plainly.
- **The game.** If it did tick, the universe would be running at about 10⁴³ frames a second. A game
  engine doesn't simulate the whole world at full detail; it renders what an observer can perceive.
- **The idea.** [CLIP] Maybe consciousness is the renderer: the thing that stitches an impossibly
  fine sequence of ticks into the moment you call "now". Our own perception clearly works in chunks
  far coarser than that, moments tens of milliseconds long [CHECK: cite a source for perception
  windows], which is exactly what a renderer with a budget would do.
- **The prediction engine.** A language model predicts the next token. A popular view in
  neuroscience, predictive processing, says the brain is mostly predicting its next input too.
  [CHECK: keep the description fair to the theory.] If both are prediction engines, is the
  difference the substrate, or something else?
- **Where the line is.** Someone on our call argued machines only imitate emotion and awareness is
  human. Steelman that. Then the hard part: dogs clearly experience things; plants respond to
  stimuli. Is responding to stimuli awareness? Nobody has a test for it, and that's the honest
  state of the science.
- **Say "I don't know" out loud.** The point isn't to believe it. It's that thinking about systems
  as budgets gives you a new angle on one of the oldest questions there is.

**Transition (drafted):**
> Which brings me to your homework. Because one of these questions you can actually go and test
> this week.

---

## 6. Homework (drafted, ~1 min)

> Download an open model and run it on your own machine this week. Tools like Ollama or LM Studio
> make it a ten-minute job. Pick the biggest one your hardware can actually hold, give it a real
> problem from your work, and note two things: how good the answer was, and how hot your machine
> got. That's the whole debate from The Bill, on your own desk.
>
> Tell me what you ran and what happened. I'll read the best ones at the top of next week's
> episode.

---

## 7. Shutdown (drafted, ~30 s)

> That's [SHOW NAME], episode one. If this was useful, subscribe. There's a new episode every week,
> and a short every day in between. Everything else I'm building is at karlsteltenpohl.com.
>
> Next week: [FILL: next week's theme].
>
> Spend your budget well. See you next frame.

*[Theme out]*

---

## Fact check before recording
- [ ] Planck time ≈ 5.39 × 10⁻⁴⁴ s; 1 / t_P ≈ 1.85 × 10⁴³ per second. (Standard values; confirm wording.)
- [ ] Perception windows "tens of milliseconds": find one citable source, or soften to "far coarser".
- [ ] Predictive processing: describe it fairly (Friston, Clark).
- [ ] The ~430 GB Nvidia open model: name and size, or drop it.
- [ ] Model memory rule of thumb: 70B at 4-bit ≈ 35–40 GB (confirm wording).
- [ ] Your electricity rate, and fill in the monthly number.
- [ ] Impostors and level of detail: general practice; don't claim how any one named game does it.
- [ ] Nothing names teammates, the company's internal tools or ticket numbers without their OK.

## Stories only you can fill
- [ ] The night you cleared the review queue: what you decided, where you overruled the model.
- [ ] A frame-budget moment with VISUALZ at a live show.
- [ ] Superfly launch day: what broke first, or what you precomputed.

## Clip candidates (next week's shorts)
1. Cold open: the universe's frame rate (the example-4 short is a version of it).
2. The forest is mostly pictures (example-3).
3. Twelve releases in one sprint (example-2).
4. "The model made the calls. I decided which calls were allowed to be made without me."
5. The power bill is the new subscription.

## Parked for future episodes (from the inbox)
- Gravity: we can measure it, but we don't know what generates it (Root Access).
- AI autonomy and guardrails; how a self-driving car chooses to fail (Root Access).
- From dial-up and AOL proggies to coding agents (a "career arc" episode) [STORY].
- Security: Kali in a VM, Hack This Site; how I'd learn security today.
- Training data and books: destructive vs non-destructive scanning, the fair-use ruling [CHECK first].
- Offline AI boxes with Wikipedia: resilience as a system design problem.
- Authenticity vs manufactured attention: building things instead of chasing reach.
