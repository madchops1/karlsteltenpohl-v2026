// Timeline entries, oldest first. Two sources:
//   - src/data/projects.json — every project/role on the site
//   - src/data/timeline.json — timeline-only moments that have no project page
// Pure (no DOM, no Vite imports): the client and scripts/prerender.mjs both
// call it, so the 3D view, the terminal listing and the static page agree.
//
// A timeline.json entry:
//   { "id": "unique-id", "date": "2026-07" | "2026", "end": "2027-01" (optional),
//     "kind": "moment" | "role" | "consulting" | "education" | "project" | "summit" | "life" (default "moment"),
//     "job": "...", "company": "..." (roles only — shown as "job @ company"),
//     "within": "<id of a role>" (optional — a moment that happened during that
//       role: it is drawn on the role's block instead of getting one of its own.
//       Such a moment may carry "job": the title held from then on),
//     "short": "..." (optional — a few words, for where the full title cannot fit),
//     "title": "...", "description": "...",
//     "skills": ["PHP", "MySQL"] (optional — proficiencies used; same field in projects.json),
//     "image": { "src": "/images/timeline/x.jpg", "alt": "..." } (optional),
//     "video": { "src": "/videos/x.mp4", "poster": "/images/x.jpg", "title": "...", "start": 120 } (optional —
//       played in the entry's panel, from `start` seconds in),
//     "links": [{ "label": "...", "url": "..." }] (optional) }
//
// A summit is a mountain climbed: { "id", "kind": "summit", "date": "2024-07-13",
//   "peak": { "name": "Mt. Bierstadt", "elevation": 14066, "range": "Front Range" } }.
// Its title, caption and description are written from the peak unless given,
// and the peak becomes a badge on the board. One with no date yet is left out.
//
// "life" is everything that is not work: where it started, trips, time outdoors.
// It is drawn like a moment. Any entry may carry
//   "badge": { "name": "Philmont", "icon": "Backpack", "note": "76 miles" }
// to earn a round badge of its own (icon: a key in src/skill-icons.js), and
// "label" to say when in its own words ("1985", "age 15") while `date` places it,
// and "place": { "name": "Cimarron, NM", "lat": 36.51, "lon": -104.92 } when it
// happened away from home: the globe goes there while the entry is in focus.
//
// A projects.json entry may add "start" / "end" ("YYYY-MM") next to `year`:
// `year` stays the label, the months place the block precisely. It takes
// "within" and "short" as well, and a role may set "job" when the title it
// started with is not the one in its page title.

export const KINDS = ['role', 'consulting', 'education', 'project', 'moment', 'summit', 'life']

export const feet = (n) => `${Number(n).toLocaleString('en-US')}′`

// "2016-07" → 2016.5 · "2016" → 2016 · "2016-07-16" → mid-July · "Present" → null
export function parseDate(s) {
  const m = String(s || '').match(/((?:19|20)\d{2})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/)
  if (!m) return null
  const month = m[2] ? Math.min(12, Math.max(1, Number(m[2]))) : 1
  const day = m[3] ? Math.min(31, Math.max(1, Number(m[3]))) : 1
  return Number(m[1]) + (month - 1 + (day - 1) / 31) / 12
}

// An end month means "until that month". A January end parses to a whole
// number, which the layout would read as a year-only date (the entire year),
// so nudge it just past the boundary.
function parseEnd(s) {
  const t = parseDate(s)
  return t !== null && /-\d/.test(String(s)) && Number.isInteger(t) ? t + 0.001 : t
}

// projects.json `year`: "2016" · "2016–2018" · "2024–Present"
function parseYearRange(year) {
  const years = String(year || '').match(/(?:19|20)\d{2}/g) || []
  const start = years.length ? Number(years[0]) : null
  const present = /present/i.test(year || '')
  const end = present ? null : years.length > 1 ? Number(years[1]) : start
  return { start, end, present }
}

// role titles carry their dates ("… - Label Insight 2015"); the timeline shows
// dates separately, so trim a trailing year / year range off the title
export function shortTitle(title) {
  return title
    .replace(/[\s\-–—]*(?:19|20)\d{2}(?:\s*[-–—]\s*(?:(?:19|20)\d{2}|present))?\s*$/i, '')
    .trim() || title
}

// "Sr. Frontend Engineer - Oranj Financial Advisor Tools 2016-2018" →
// job "Sr. Frontend Engineer", company "Oranj", what "Oranj Financial Advisor Tools"
function roleParts(p) {
  if (!(p.kind === 'role' || p.employer)) return {}
  const [job, ...rest] = shortTitle(p.title).split(/\s+-\s+/)
  const what = rest.join(' - ')
  return { job: p.job || job, company: p.employer?.name || rest[0] || '', short: what || job }
}

export function buildTimeline(projects, extras = []) {
  const entries = []

  projects.forEach((p, i) => {
    const range = parseYearRange(p.year)
    if (range.start === null) return
    const present = range.present
    const start = (p.start && parseDate(p.start)) ?? range.start
    const end = present ? null : (p.end && parseEnd(p.end)) ?? range.end
    entries.push({
      id: p.slug,
      kind: p.kind || (p.employer ? 'role' : 'project'),
      title: shortTitle(p.title),
      fullTitle: p.title,
      label: p.year,
      start,
      end,
      present,
      description: p.description,
      image: p.images?.[0] || null,
      slug: p.slug,
      links: p.links || [],
      skills: p.skills || [],
      ...roleParts(p),
      ...(p.short && { short: p.short }),
      within: p.within || null,
      // projects.json is newest first, so within one year later rows are older
      order: -i,
    })
  })

  extras.forEach((x, i) => {
    const start = parseDate(x.date)
    if (start === null) return
    const present = /present/i.test(x.end || '')
    // no end: it lasted no longer than its date (parseEnd keeps a January date
    // from reading as the whole year)
    const end = present ? null : parseEnd(x.end || x.date)
    const peak = x.kind === 'summit' && x.peak ? x.peak : null
    const title = x.title || (peak ? `Summited ${peak.name}` : '')
    entries.push({
      id: x.id || `moment-${i}`,
      kind: KINDS.includes(x.kind) ? x.kind : 'moment',
      title,
      fullTitle: title,
      label: x.label || [x.date, x.end].filter(Boolean).join('–').replace(/-(\d{1,2})/g, '/$1'),
      start,
      end,
      present,
      description:
        x.description ||
        (peak ? `Stood on top of ${peak.name}: ${feet(peak.elevation)}, in Colorado’s ${peak.range}.` : ''),
      image: x.image || x.images?.[0] || null,
      images: x.images || (x.image ? [x.image] : []), // more than one: the media window pages through them
      video: x.video || null,
      spotify: x.spotify || null,
      peak,
      place: x.place || null,
      badge: x.badge || (peak ? { name: peak.name, icon: 'Summit', note: feet(peak.elevation) } : null),
      slug: null,
      links: x.links || [],
      skills: x.skills || [],
      ...(x.job && { job: x.job, company: x.company || '', short: x.company || x.title }),
      ...(peak && { short: `${peak.name} ${feet(peak.elevation)}` }),
      ...(x.short && { short: x.short }),
      within: x.within || null,
      order: i,
    })
  })

  entries.sort((a, b) => a.start - b.start || a.order - b.order)
  // "within" must name another entry; anything else is dropped, so every
  // consumer can trust it
  const ids = new Set(entries.map((e) => e.id))
  for (const e of entries) if (!ids.has(e.within) || e.within === e.id) e.within = null
  return entries
}

// Where the story is told from: the list opens here, newest first, with
// everything earlier folded away, and the 3D view fast-forwards to it.
export const STORY_START = 'columbia-college-chicago'
export function storyStart(entries) {
  return entries.find((e) => e.id === STORY_START) || entries[0] || null
}
export function splitTimeline(entries) {
  const cut = storyStart(entries)?.start ?? -Infinity
  const newest = [...entries].reverse()
  return { recent: newest.filter((e) => e.start >= cut), earlier: newest.filter((e) => e.start < cut) }
}

export function timelineSpan(entries) {
  if (!entries.length) return { first: 0, last: 0 }
  return { first: Math.floor(entries[0].start), last: Math.floor(entries[entries.length - 1].start) }
}

// src/data/places.json — where home was, oldest first:
//   { "date": "2009" | "2009-06", "name": "Chicago, IL", "lat": 41.88, "lon": -87.63,
//     "skyline": "chicago" }
// The 3D view draws them on a globe, with a line following each move, and puts
// that home's skyline (a key of CITIES in src/skyline.js) behind the board.
export function buildPlaces(places = []) {
  return places
    .map((p) => ({ t: parseDate(p.date), name: p.name, lat: Number(p.lat), lon: Number(p.lon), skyline: p.skyline || null }))
    .filter((p) => p.t !== null && Number.isFinite(p.lat) && Number.isFinite(p.lon))
    .sort((a, b) => a.t - b.t)
}
