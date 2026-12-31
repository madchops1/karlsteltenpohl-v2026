# karlsteltenpohl.com

Personal portfolio as an ASCII terminal. Type commands (`help`, `ls`, `open <slug>`)
or just click — every project from the previous site lives at the same
`/projects/<slug>` URL.

## Stack

- Vanilla HTML/CSS/JS + [Vite](https://vitejs.dev). One runtime dependency:
  [three](https://threejs.org) for the WebGL glitch reveal when media opens
  (lazy-loaded, skipped under `prefers-reduced-motion` / no WebGL / no JS).
- The masthead banner is a live 3D ASCII render (`src/banner3d.js`): the block
  letters are rebuilt as voxels, rendered offscreen, and drawn back
  as shaded glyphs on a canvas every frame. The static banner stays as the fallback.
- Boot screen (inline in `index.html`, so it paints before any bundle): the QR
  portrait spins as a 3D CSS badge over a BIOS-style log driven by real load
  steps, then flies into its masthead slot while the 3D logo decodes in. Skipped
  without JS, under `crt off` and reduced motion.
- Build-time prerender: `scripts/prerender.mjs` stamps a real static HTML page
  per project (full content, per-page meta/OG, sitemap), and `scripts/verify.mjs`
  fails the build unless all 26 projects are present and complete.
- Deployed to GitHub Pages by `.github/workflows/deploy.yml` on push to `main`.

## Develop

```sh
npm install
npm run dev       # dev server
npm run build     # dist/ = vite build + prerender + verify
npm run preview   # serve dist/
```

## Content

`src/data/projects.json` is the canonical content (migrated once from the old
Squarespace site by `scripts/migrate.mjs` — do not re-run it; edit the JSON).
Images live in `public/images/projects/<slug>/`.

## Timeline

The home page `/` is the whole story under the banner and intro: a 3D
infographic that builds left to right as you move through the years
(`src/timeline.js`, its own lazy chunk) over a plain text list that
is also the prerendered page, newest first, with everything before
`STORY_START` (Columbia College, 2003, in `src/timeline-data.js`) folded
into one line (the `timeline` command prints the list again; the old
`/timeline` URL loads home). The 3D view is the site's background
(`src/backdrop.js`): once the page is idle it builds up to now behind the
terminal, then loops back to that entry and plays on from it. The titlebar's
tabs switch the background between it and Minesweeper (remembered); a click on
it, or on the active `timeline ⤢` tab, expands it to the full screen, and Esc or
`[× close]` puts it back.

One focus ties the terminal, the timeline and the side window together
(`src/focus.js`): the list entry you scroll to or point at, or the project you
open, is where the timeline behind glides to and holds, and the side window
(`src/media.js`) shows its media and what it was. With nothing held in the
terminal, the window follows the timeline as it plays by itself.
Entries come from two places, merged by
`src/timeline-data.js`:

- every entry in `projects.json` — its `year` places it; an `employer` field (or
  `"kind": "role"`) makes it a role, anything else is a project;
- `src/data/timeline.json` — moments that are *only* on the timeline:

```json
{
  "id": "unique-id",
  "date": "2014-06",
  "end": "2015-01",
  "kind": "moment",
  "title": "Short title",
  "description": "A sentence or two.",
  "skills": ["PHP", "MySQL"],
  "image": { "src": "/images/timeline/unique-id.jpg", "alt": "…" },
  "links": [{ "label": "Read more", "url": "https://…" }]
}
```

Only `date` (`YYYY` or `YYYY-MM`) and `title` are required. `end` may be
`"present"`; `kind` may also be `role`, `consulting`, `education` or `project`
(all drawn as bars, a `moment` included: without an `end` it is a one-month sliver with its title trailing after it). A `role` here also takes `job`
and `company`, shown as "job @ company" while it runs. A `projects.json` entry
takes `"kind": "consulting"` the same way.

A moment can belong to a role: give it `"within": "<the role's id or slug>"`
(either file). It keeps its own block, tied to the role's block by a line, and
the role's panel lists it. If it has an image, the picture stands on its block.
Add `"job"` to such a moment when the title changed there (a promotion), and
`"short"` for the few words shown beside its block.

A mountain climbed is a `summit`: it needs no title, only the day and the peak.

```json
{
  "id": "summit-mt-bierstadt",
  "kind": "summit",
  "date": "2024-07-13",
  "peak": { "name": "Mt. Bierstadt", "elevation": 14066, "range": "Front Range" },
  "links": [{ "label": "14ers.com checklist", "url": "https://…" }]
}
```

It is drawn like a moment, captioned with the peak and its height, and earns a
round peak badge on the board and in the tray. A summit with an empty `date`
is left off the timeline until the date is filled in.

`"kind": "life"` is for everything that is not work (where it started, trips,
time outdoors). It is drawn like a moment; `"label"` says when in its own words
while `date` places it. Any entry may carry
`"badge": { "name": "Philmont", "icon": "Backpack", "note": "76 miles" }` to earn
a round badge of its own (`icon` is a key in `src/skill-icons.js`).

`src/data/places.json` lists where home was, oldest first
(`{ "date": "2009", "name": "Chicago, IL", "lat": 41.88, "lon": -87.63 }`). The
3D view shows it as a globe that turns to the current home, with an arc drawn
for each move.

A `projects.json` entry may add `"start"` / `"end"` (`YYYY-MM`) beside `year`
to place its block to the month; `year` stays the visible label. Role titles
and dates follow the LinkedIn profile.

`skills` (optional, on `projects.json` entries too) lists the proficiencies an
entry used. Each distinct name becomes a badge on the board where it first
appears, so spell a skill the same way everywhere.

## Commands

`help` `ls` `open <slug>` `timeline` `about` `contact` `home` `clear` `crt on|off` `glitch`
— plus tab completion, arrow-key history, and a few easter eggs.
