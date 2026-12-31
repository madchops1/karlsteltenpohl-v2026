// Popup ads for Karl's projects, drawn as small windows like the terminal's. Any of the
// 27 projects can appear, but the three featured (VISUALZ 3, the CVJ-1 deck, The
// Desire Company) come up far more often. A fresh random one pops up
// every 30s (the first one 30s after boot), scattered and askew at a random
// size, up to MAX_OPEN on screen at once (the oldest recycles past that). Each can
// be dragged by its title bar or dismissed with the ×, and closes itself after
// LIFETIME_MS (the countdown in its footer pauses while it's hovered or dragged).
// Ads decode in through a field of ASCII glyph noise with a burst of glitch, and
// get eaten by glyphs and collapse like a CRT switching off on the way out. Its CTA routes into the
// matching project page via the router (an internal /projects/<slug> link the
// router intercepts). Purely decorative: suppressed while the Konami dodge-flyer
// is running, gated behind effects (hidden by `crt off`, suppressed under
// prefers-reduced-motion via applyCrtPreference), and aria-hidden so the noise
// stays out of assistive tech — the same projects are reachable from `ls`.
import './styles/ads.css'
import { withBase } from './router.js'
import { asciiWipe } from './asciiwipe.js'
import projects from './data/projects.json'

// Each ad has two actions: `more` reads the project inside the terminal (internal
// /projects/<slug> route the router intercepts); `cta` launches the real product
// site (`url`, opened in a new tab) when there is one. The three featured projects
// get hand-written copy here; every other project gets a generated ad below.
const CURATED = [
  {
    slug: 'visualz', theme: 'ad--cyan',
    bar: 'VISUALZ3.EXE', badge: 'NEW',
    title: 'VISUALZ 3', sub: 'Real-time VJ workstation',
    blurb: 'Make video as performable as audio — generate, mix, layer & FX your visuals live.',
    marquee: '60 fps · node fx · live visuals · midi + audio reactive ·',
    stat: '★ SYSTEM v3.x.x',
    more: 'see more', cta: '▶ launch', url: 'https://visualzstudio.com',
  },
  {
    slug: 'cvj-1', theme: 'ad--magenta',
    bar: 'CVJ-1.SYS', badge: 'HOT',
    title: 'CVJ-1', sub: 'Touchscreen VJ deck',
    blurb: 'Spin visuals like a DJ. A compact hardware deck built around VISUALZ 3.',
    marquee: 'touch · perform · hands-on · built for the stage ·',
    stat: 'LIMITED RUN',
    more: 'see more', cta: '▶ grab it', url: 'https://visualzstudio.com/cvj-1-vj-deck',
  },
  {
    slug: 'the-desire-company', theme: 'ad--violet',
    bar: 'DESIRE.CO', badge: '★★★★★',
    title: 'THE DESIRE CO.', sub: 'Engineering that ships',
    blurb: 'Product strategy, platforms & portals. Karl leads engineering — Director since 2026.',
    marquee: 'product · platforms · strategy · shipping since 2019 ·',
    stat: 'EST. 2019 // REMOTE',
    more: 'read more', cta: '▶ visit', url: 'https://thedesirecompany.com',
  },
]

const FEATURED_WEIGHT = 6 // featured ads surface ~6× as often as the rest
const THEMES = ['ad--cyan', 'ad--magenta', 'ad--violet']
const BADGES = ['NEW', 'HOT', 'WOW', '★★★★★', 'RARE', 'FRESH', 'RETRO', 'BONUS']

// pull a punchy headline out of a project title — résumé entries read
// "Role - Company Year" (take the company); product entries keep their own name
function headline(p) {
  const parts = p.title.split(/\s+[-–—]\s+/)
  const t = (parts.length > 1 ? parts[1] : parts[0]).replace(/\s*\b(?:19|20)\d{2}\b.*$/, '').trim()
  return t || parts[0] || p.title
}
function blurbOf(p) {
  const first = p.description.split('\n\n')[0].split(/(?<=[.!?])\s/)[0]
  return first.length > 108 ? first.slice(0, 107).trimEnd() + '…' : first
}
// generated ad for any non-featured project, from its projects.json entry
function generate(p, i) {
  const head = headline(p)
  const ext = p.links.find((l) => /^https?:/i.test(l.url))
  return {
    slug: p.slug,
    theme: THEMES[i % THEMES.length],
    bar: head.toUpperCase(),
    badge: BADGES[i % BADGES.length],
    title: head,
    sub: p.year || 'From the archive',
    blurb: blurbOf(p),
    marquee: `${head.toLowerCase()} · portfolio · karl steltenpohl ·`,
    stat: p.year ? '// ' + p.year : '// ARCHIVE',
    more: 'see more', cta: '▶ visit', url: ext ? ext.url : null,
  }
}

// the full pool: one ad per project (curated copy for the featured three, generated
// for the rest), each tagged with a selection weight
const curatedBySlug = new Map(CURATED.map((a) => [a.slug, a]))
const POOL = projects.map((p, i) => ({
  ...(curatedBySlug.get(p.slug) || generate(p, i)),
  weight: curatedBySlug.has(p.slug) ? FEATURED_WEIGHT : 1,
}))

const FIRST_MS = 30000 // quiet period — no popups for the first 30s after boot
const PERIOD_MS = 30000 // then a fresh random ad every 30s
const LIFETIME_MS = 15000 // each ad closes itself after this long on screen
const IN_MS = 650 // ASCII decode-in
const OUT_MS = 420 // ASCII eat-out, before the CRT collapse
const MAX_OPEN = 3 // keep the screen busy but bounded — oldest recycles past this
const SIZES = ['ad--sm', 'ad--md', 'ad--lg'] // random size tier per spawn
const ZONES = ['p0', 'p1', 'p2'] // scatter spots — a spawn avoids occupied ones

let started = false
let topZ = 901
let host = null
let lastSlug = null
const openAds = [] // currently-visible ad boxes, oldest first

export function initAds() {
  if (started) return
  started = true
  host = document.createElement('div')
  host.id = 'ads'
  host.setAttribute('aria-hidden', 'true')
  document.body.appendChild(host)
  // the 30s beat starts at the first popup, not at init — otherwise both timers
  // would land together and open two ads at once
  setTimeout(() => {
    tick()
    setInterval(tick, PERIOD_MS)
  }, FIRST_MS)
}

// Don't pop ads while the Konami dodge-flyer owns the screen, or when effects are
// off (crt off / reduced motion also hides #ads via CSS). Missed ticks just wait
// for the next 30s beat — no catch-up pile.
function suppressed() {
  const cl = document.documentElement.classList
  return cl.contains('crt-off') || cl.contains('flyer-on')
}

function tick() {
  if (suppressed()) return
  while (openAds.length >= MAX_OPEN) close(openAds[0])
  spawn(pickAd(), pickZones(), SIZES[(Math.random() * SIZES.length) | 0])
}

// random project — never one already on screen, and never the same one twice in a
// row (so it still varies when only one is showing). Falls back gracefully if the
// pool is smaller than what's open.
function pickAd() {
  const openSlugs = new Set(openAds.map((el) => el.dataset.slug))
  let pool = POOL.filter((a) => !openSlugs.has(a.slug))
  if (!pool.length) pool = POOL.filter((a) => a.slug !== lastSlug)
  if (!pool.length) pool = POOL
  const ad = weightedPick(pool)
  lastSlug = ad.slug
  return ad
}

// weighted random draw — featured ads (higher weight) come up more often
function weightedPick(pool) {
  let total = 0
  for (const a of pool) total += a.weight
  let r = Math.random() * total
  for (const a of pool) if ((r -= a.weight) < 0) return a
  return pool[pool.length - 1]
}

// Popups never cover the media window: a spawn takes a free scatter spot that
// stays clear of it, and is skipped (until the next beat) when none does. The
// window also stacks above #ads (media.css), so a dragged popup slides under it.
const mediaRect = () => {
  const w = document.getElementById('media-win')
  if (!w || w.hidden) return null
  const r = w.getBoundingClientRect()
  return r.width ? r : null
}
const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

// the free zones in random order (MAX_OPEN ≤ ZONES, so one is always free)
function pickZones() {
  const used = new Set(openAds.map((el) => el.dataset.zone))
  const free = ZONES.filter((z) => !used.has(z))
  const pool = free.length ? free : [...ZONES]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool
}

function spawn(ad, zones, size) {
  if (suppressed()) return
  const href = withBase(`/projects/${ad.slug}`)
  const el = document.createElement('div')
  el.className = `ad ${ad.theme} ${size}`
  el.dataset.slug = ad.slug
  el.innerHTML = `
    <div class="ad-bar">
      <span class="ad-dots">
        <button class="ad-close" type="button" tabindex="-1" aria-label="close ad"></button><i class="ad-min" aria-hidden="true"></i><i class="ad-max" aria-hidden="true"></i>
      </span>
      <span class="ad-bar-title">~/ads/${ad.slug}</span>
    </div>
    <div class="ad-body">
      <span class="ad-badge" aria-hidden="true">${ad.badge}</span>
      <a class="ad-hero" href="${href}" tabindex="-1" aria-hidden="true">
        <span class="ad-thumb"><img src="${withBase(`/images/projects/${ad.slug}/01.jpg`)}" alt="" loading="lazy" decoding="async"></span>
      </a>
      <div class="ad-copy">
        <div class="ad-title">${ad.title}</div>
        <div class="ad-sub">${ad.sub}</div>
        <p class="ad-blurb">${ad.blurb}</p>
      </div>
      <div class="ad-marquee" aria-hidden="true"><span>${ad.marquee}&nbsp;&nbsp;${ad.marquee}&nbsp;&nbsp;</span></div>
      <div class="ad-actions">
        <a class="ad-btn ad-more" href="${href}" tabindex="-1" aria-hidden="true">${ad.more}</a>
        ${ad.url ? `<a class="ad-btn ad-cta" href="${ad.url}" target="_blank" rel="noopener noreferrer" tabindex="-1" aria-hidden="true">${ad.cta}</a>` : ''}
      </div>
      <div class="ad-foot" aria-hidden="true">
        <span>${ad.stat}</span>
        <span class="ad-timer"></span>
      </div>
    </div>`

  // try each free spot; keep the first one that stays clear of the media window
  el.style.visibility = 'hidden'
  host.appendChild(el)
  const media = mediaRect()
  const zone = zones.find((z) => {
    el.classList.add(z)
    if (!media || !overlaps(el.getBoundingClientRect(), media)) return true
    el.classList.remove(z)
    return false
  })
  if (!zone) {
    el.remove()
    return
  }
  el.dataset.zone = zone
  el.style.visibility = ''
  el.style.zIndex = ++topZ
  el.addEventListener('pointerdown', () => { el.style.zIndex = ++topZ }, true)

  el.querySelector('.ad-close').addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    close(el)
  })
  // let the router (internal) or the browser (external new tab) handle the click,
  // then dismiss the popup
  el.querySelectorAll('a.ad-hero, a.ad-more, a.ad-cta').forEach((a) =>
    a.addEventListener('click', () => setTimeout(() => close(el), 30))
  )

  makeDraggable(el, el.querySelector('.ad-bar'))
  openAds.push(el)
  startCountdown(el)
  el.classList.add('ad-glitch')
  asciiWipe(el, false, IN_MS).then(() => el.classList.remove('ad-glitch'))
}

// self-destruct timer: ticks only while nobody is touching the ad (hover, drag)
// and the tab is visible; flickers through its last couple of seconds
function startCountdown(el) {
  const label = el.querySelector('.ad-timer')
  let left = LIFETIME_MS
  let held = false
  el.addEventListener('pointerenter', () => { held = true })
  el.addEventListener('pointerleave', () => { held = false })
  const show = () => { label.textContent = `auto-close ${String(Math.ceil(left / 1000)).padStart(2, '0')}s` }
  show()
  el._countdown = setInterval(() => {
    if (held || document.hidden || el.classList.contains('dragging')) return
    left -= 250
    show()
    el.classList.toggle('ad-dying', left <= 2500)
    if (left <= 0) close(el)
  }, 250)
}

function close(el) {
  if (el._closing) return
  el._closing = true
  clearInterval(el._countdown)
  const i = openAds.indexOf(el)
  if (i !== -1) openAds.splice(i, 1)
  el.classList.remove('ad-dying')
  el.classList.add('ad-glitch')
  el.style.pointerEvents = 'none'
  asciiWipe(el, true, OUT_MS).then(() => {
    el.classList.add('closing') // CRT collapse
    el.addEventListener('animationend', () => el.remove(), { once: true })
    setTimeout(() => el.remove(), 400) // fallback if animations are off
  })
}

export function makeDraggable(el, bar) {
  let dragging = false
  let sx = 0
  let sy = 0
  let ox = 0
  let oy = 0
  bar.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ad-close')) return
    dragging = true
    const r = el.getBoundingClientRect()
    ox = r.left
    oy = r.top
    sx = e.clientX
    sy = e.clientY
    el.style.left = ox + 'px'
    el.style.top = oy + 'px'
    el.style.right = 'auto'
    el.style.bottom = 'auto'
    el.style.transform = 'none' // switch off the CSS tilt/centering while dragging
    el.classList.add('dragging')
    bar.setPointerCapture(e.pointerId)
  })
  bar.addEventListener('pointermove', (e) => {
    if (!dragging) return
    el.style.left = ox + (e.clientX - sx) + 'px'
    el.style.top = oy + (e.clientY - sy) + 'px'
  })
  const end = () => {
    if (!dragging) return
    dragging = false
    el.classList.remove('dragging')
  }
  bar.addEventListener('pointerup', end)
  bar.addEventListener('pointercancel', end)
}
