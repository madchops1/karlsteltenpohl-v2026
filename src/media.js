// The side window: what is in focus, beside the terminal. Images and videos
// live here, not in the terminal (output prints each one as a one-line
// reference, render.js mediaRef), and so does a timeline entry: its media on
// top, what it was below. It shows whichever is in focus:
//   - the reference or timeline entry nearest the middle of the terminal as you
//     scroll (wide screens with a mouse; on touch a tap opens a reference),
//   - one you hover, focus or click (a click pins it until you close it),
//   - with nothing in the terminal holding it, wherever the 3D timeline behind
//     has got to as it plays by itself,
//   - an Instagram post pointed at on the 3D timeline (a click keeps it up).
// The terminal's focus is shared (focus.js): the timeline behind it glides to
// the entry you are looking at, on every screen size.
// It decodes in through ASCII glyphs, glitches on every swap, and gets eaten by
// glyphs and switches off like a CRT when nothing is in focus. The green dot
// (or a click on the picture) blows it up; Esc or the green dot again brings it
// back. Without effects (crt off, reduced motion) it simply shows and hides.
import './styles/media.css'
import { asciiWipe } from './asciiwipe.js'
import { glitchReveal, effectsEnabled } from './glitch.js'
import { entryMedia, entryPath } from './render.js'
import { withBase } from './router.js'
import { getFocus, onFocus, onPeek, setFocus } from './focus.js'

const IN_MS = 520
const OUT_MS = 320
const HIDE_MS = 650 // grace before an unfocused window goes away

let term = null
let win = null
let ui = null
let byId = new Map() // timeline entries, by id
const st = {
  open: false,
  key: '', // which list is showing: an article, or a single timeline entry
  list: [], // media items
  index: 0,
  title: '',
  entry: null, // the timeline entry it is about, if it is one
  from: '', // 'terminal' | 'timeline': who put it up
  refs: null, // the reference buttons behind `list`, when it came from output
  pinned: false, // clicked: stays until closed or its output goes away
  gesture: false, // the next render came from a click: a video may play with sound
  dismissed: '', // a list the user closed: not shown again by scrolling/hover
  quiet: false, // closed while following the timeline: stop following it until you look at an entry
  engaged: false, // the visitor has scrolled or pointed: list entries count as focus from then on
  hover: null, // a timeline entry being previewed (or PEEK)
  peekPin: false, // the post on show was clicked: it stays until closed
  hideTimer: 0,
  token: 0, // bumps on every open/close so stale transitions bow out
}

const PEEK = {} // st.hover while a post on the 3D timeline is what is pointed at

const autoScan = () => window.matchMedia('(min-width: 641px) and (pointer: fine)').matches

export function initMedia(terminal, { entries = [] } = {}) {
  term = terminal
  byId = new Map(entries.map((e) => [e.id, e]))
  document.addEventListener('click', (e) => {
    const ref = e.target.closest?.('.media-ref')
    if (!ref) return
    e.preventDefault()
    st.dismissed = ''
    st.gesture = true
    focusRef(ref, { pin: true })
  })
  document.addEventListener('pointerover', (e) => {
    const ref = e.target.closest?.('.media-ref')
    if (ref && autoScan()) return focusRef(ref)
    const li = e.target.closest?.('.tml-item[data-id]')
    if (li && autoScan()) {
      st.engaged = true
      previewEntry(li)
    }
  })
  document.addEventListener('pointerout', (e) => {
    const li = e.target.closest?.('.tml-item[data-id]')
    if (li && !li.contains(e.relatedTarget) && st.hover === li) {
      st.hover = null
      scan()
    }
  })
  document.addEventListener('focusin', (e) => {
    const ref = e.target.closest?.('.media-ref')
    if (ref) focusRef(ref)
  })
  let raf = 0
  const onScroll = () => {
    if (raf) return
    raf = requestAnimationFrame(() => { raf = 0; scan() })
  }
  term.scroller.addEventListener('scroll', onScroll, { passive: true })
  // only a scroll the visitor made puts list entries in focus (not the boot's)
  const engage = () => {
    st.engaged = true
    if (st.hover === PEEK && st.peekPin) st.hover = null // back in the terminal: a kept post lets go
  }
  for (const type of ['wheel', 'touchmove', 'pointerdown']) term.scroller.addEventListener(type, engage, { passive: true })
  term.scroller.addEventListener('keydown', (e) => { if (/^(Page|Arrow|Home|End| )/.test(e.key)) engage() })
  // new output (or a cleared screen) changes what is in view
  new MutationObserver(onScroll).observe(term.screen, { childList: true, subtree: true })
  window.addEventListener('resize', () => { if (st.open) place() })
  new MutationObserver(() => { if (st.open) place() })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && win?.classList.contains('mw-full')) {
      e.stopPropagation()
      setFull(false)
    }
  }, true)
  // the timeline playing by itself: show where it is, when nothing else is up
  onFocus(({ id, source }) => {
    if (source !== 'timeline') return
    if (id) followTimeline(id)
    else if (st.open && st.from === 'timeline') hide() // the timeline went away
  })
  // a post pointed at on the 3D timeline: up while the pointer is on it
  onPeek(({ item, pin }) => {
    if (!item) {
      if (st.hover === PEEK && !st.peekPin) {
        st.hover = null
        settle()
      }
      return
    }
    st.hover = PEEK
    st.peekPin = pin
    if (pin) st.gesture = true // a click: its video may play with sound
    show({ key: `peek:${item.id}`, list: item.media, index: 0, title: item.path, refs: null, entry: item.entry, from: 'timeline' })
  })
}

// --- what is in focus ---

function refsOf(ref) {
  const group = ref.closest('article') || ref.closest('.media-refs') || ref.parentElement
  return { group, refs: [...group.querySelectorAll('.media-ref')] }
}
const keyOf = (group) => {
  if (!group._mediaKey) group._mediaKey = `g${Math.random().toString(36).slice(2, 8)}`
  return group._mediaKey
}
// the project an article in the terminal is, as a timeline entry
function articleEntry(node) {
  const m = node?.closest?.('article')?.dataset.path?.match(/^~\/projects\/(.+)$/)
  return (m && byId.get(m[1])) || null
}

// tell the timeline what the terminal is looking at (null lets it go)
function lookAt(entry) {
  if (entry) {
    st.quiet = false
    setFocus(entry.id, 'terminal')
  } else if (getFocus().source === 'terminal') {
    setFocus(null, 'terminal')
  }
}

function focusRef(ref, { pin = false } = {}) {
  const { group, refs } = refsOf(ref)
  const key = keyOf(group)
  lookAt(articleEntry(ref))
  if (!pin && st.dismissed === key) return
  if (pin) st.pinned = true
  show({
    key,
    list: refs.map((r) => JSON.parse(r.dataset.media)),
    index: refs.indexOf(ref),
    title: `${group.dataset?.path || '~'}/media`,
    refs,
    entry: null,
    from: 'terminal',
  })
}

function showEntry(entry, from) {
  const key = `tml:${entry.id}`
  if (st.dismissed === key) return
  show({ key, list: entryMedia(entry) || [], index: 0, title: entryPath(entry), refs: null, entry, from })
}

function previewEntry(li) {
  st.hover = li
  const entry = byId.get(li.dataset.id)
  if (!entry) return
  lookAt(entry)
  showEntry(entry, 'terminal')
}

function followTimeline(id) {
  if (!id || st.quiet || st.hover || !autoScan()) return
  if (st.open && st.from === 'terminal') return // the terminal holds the window
  const entry = byId.get(id)
  if (entry) showEntry(entry, 'timeline')
}

// whatever is nearest the middle of the terminal's viewport, if any is in it:
// a media reference, or (once you have scrolled) an entry of the timeline list
function scan() {
  if (st.open && st.refs && !st.refs[0]?.isConnected) {
    st.pinned = false // its output went away
    st.refs = null
  }
  if (st.hover) return
  const box = term.scroller.getBoundingClientRect()
  const mid = box.top + box.height * 0.5
  let best = null
  let bestD = Infinity
  const sel = st.engaged ? '.media-ref, .tml-item[data-id]' : '.media-ref'
  for (const node of term.screen.querySelectorAll(sel)) {
    if (!node.offsetParent) continue // folded away (the earlier years)
    const r = node.getBoundingClientRect()
    if (r.bottom < box.top + 8 || r.top > box.bottom - 8) continue
    const d = Math.abs((r.top + r.bottom) / 2 - mid)
    if (d < bestD) { bestD = d; best = node }
  }
  const item = best?.classList.contains('tml-item') ? best : null
  // the timeline behind follows on every screen size; the window only where there is room
  const entry = item ? byId.get(item.dataset.id) : best ? articleEntry(best) : projectInView(box, mid)
  if (!autoScan()) {
    lookAt(entry)
    return settle()
  }
  if (item && entry) {
    lookAt(entry)
    return showEntry(entry, 'terminal')
  }
  if (best) {
    // a pinned list keeps its picture until something else is scrolled to
    if (st.pinned && st.refs?.includes(best)) return lookAt(entry)
    st.pinned = false
    return focusRef(best)
  }
  lookAt(entry)
  settle()
}
// an open project with no pictures still puts its entry in focus
function projectInView(box, mid) {
  for (const a of term.screen.querySelectorAll('article.project[data-path^="~/projects/"]')) {
    const r = a.getBoundingClientRect()
    if (r.top < mid && r.bottom > mid) return articleEntry(a)
  }
  return null
}

// nothing hovered: keep a pinned window, otherwise go away after a moment
// (or back to following the timeline, when the terminal has let go of it)
function settle() {
  clearTimeout(st.hideTimer)
  st.hideTimer = setTimeout(() => {
    if (st.hover) return
    if (st.pinned && st.refs?.[0]?.isConnected) return
    if (autoScan() && anyRefInView()) return scan()
    const f = getFocus()
    if (f.source === 'timeline' && f.id && autoScan() && !st.quiet) {
      st.from = '' // let the timeline have it
      return followTimeline(f.id)
    }
    if (st.from === 'timeline' && st.open) return
    hide()
  }, HIDE_MS)
}
function anyRefInView() {
  const box = term.scroller.getBoundingClientRect()
  return [...term.screen.querySelectorAll('.media-ref')].some((ref) => {
    const r = ref.getBoundingClientRect()
    return r.bottom > box.top + 8 && r.top < box.bottom - 8
  })
}

// --- the window ---

function build() {
  win = document.createElement('div')
  win.id = 'media-win'
  win.setAttribute('role', 'region')
  win.setAttribute('aria-label', 'media viewer')
  win.hidden = true
  win.innerHTML = `
    <div class="mw-titlebar">
      <span class="tl-dots">
        <button type="button" class="tl-close" aria-label="close media" title="close"></button>
        <i class="tl-min" aria-hidden="true"></i>
        <button type="button" class="tl-max" aria-label="expand media" title="expand"></button>
      </span>
      <span class="tl-title"></span>
    </div>
    <div class="mw-stage"></div>
    <div class="mw-bar">
      <button type="button" class="mw-prev" aria-label="previous">[< prev]</button>
      <span class="mw-cap"></span>
      <button type="button" class="mw-next" aria-label="next">[next >]</button>
    </div>
    <div class="mw-strip" role="group" aria-label="all media"></div>
    <div class="mw-info"></div>`
  document.body.appendChild(win)
  ui = {
    title: win.querySelector('.tl-title'),
    stage: win.querySelector('.mw-stage'),
    cap: win.querySelector('.mw-cap'),
    strip: win.querySelector('.mw-strip'),
    bar: win.querySelector('.mw-bar'),
    info: win.querySelector('.mw-info'),
    prev: win.querySelector('.mw-prev'),
    next: win.querySelector('.mw-next'),
  }
  win.querySelector('.tl-close').addEventListener('click', () => {
    st.dismissed = st.key
    if (st.hover === PEEK) st.hover = null
    else if (st.from === 'timeline') st.quiet = true // and stop following the timeline
    st.pinned = false
    hide()
  })
  win.querySelector('.tl-max').addEventListener('click', () => setFull(!win.classList.contains('mw-full')))
  ui.prev.addEventListener('click', () => step(-1))
  ui.next.addEventListener('click', () => step(1))
  ui.strip.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]')
    if (b) go(Number(b.dataset.i))
  })
  ui.stage.addEventListener('click', (e) => {
    if (e.target.closest('video, iframe')) return
    setFull(!win.classList.contains('mw-full'))
  })
  // hovering the window itself keeps it (and a previewed entry) on screen
  win.addEventListener('pointerenter', () => clearTimeout(st.hideTimer))
  win.addEventListener('pointerleave', () => { if (!st.pinned) settle() })
}

function step(d) {
  if (st.list.length < 2) return
  go((st.index + d + st.list.length) % st.list.length)
}
function go(i) {
  st.gesture = true
  st.pinned = true
  st.index = i
  // keep the terminal's reference in step with the window
  const ref = st.refs?.[i]
  if (ref) term.scroller.scrollTo({ top: term.scroller.scrollTop + ref.getBoundingClientRect().top - term.scroller.getBoundingClientRect().top - term.scroller.clientHeight / 2, behavior: 'smooth' })
  render(true)
}

function show(next) {
  clearTimeout(st.hideTimer)
  if (!win) build()
  const same = st.open && st.key === next.key
  if (same && st.index === next.index) {
    st.from = next.from || st.from
    // clicking the line of a video that is already playing muted turns the sound on
    const v = win.querySelector('video')
    if (st.gesture && v) {
      v.muted = false
      v.play().catch(() => {})
    }
    st.gesture = false
    return
  }
  Object.assign(st, next)
  if (!st.open) {
    st.open = true
    const token = ++st.token
    win.hidden = false
    win.classList.remove('mw-off', 'mw-full')
    // reopened while still closing: that close bows out (its token is stale) and
    // would leave its wipe's canvas covering the window for good
    win.querySelectorAll('.ascii-wipe').forEach((c) => c.remove())
    place()
    render(false)
    if (effectsEnabled()) {
      win.classList.add('mw-in', 'mw-glitch')
      asciiWipe(win, false, IN_MS).then(() => {
        if (token === st.token) win.classList.remove('mw-in', 'mw-glitch')
      })
    }
    return
  }
  place()
  render(true)
}

function hide() {
  clearTimeout(st.hideTimer)
  if (!st.open) return
  st.open = false
  st.refs?.forEach((r) => r.classList.remove('media-ref-on'))
  st.key = ''
  st.from = ''
  st.entry = null
  markItem(null)
  const token = ++st.token
  win.querySelector('video')?.pause()
  const done = () => {
    if (token !== st.token) return
    win.hidden = true
    win.classList.remove('mw-off', 'mw-glitch', 'mw-full')
    win.querySelectorAll('.ascii-wipe').forEach((c) => c.remove())
    ui.stage.replaceChildren()
  }
  if (!effectsEnabled()) return done()
  win.classList.add('mw-glitch')
  asciiWipe(win, true, OUT_MS).then(() => {
    if (token !== st.token) return
    win.classList.add('mw-off')
    setTimeout(done, 260)
  })
}

// draw the current item; `swap` plays the glitch over the new picture
function render(swap) {
  const item = st.list[st.index]
  if (!item && !st.entry) return
  st.refs?.forEach((r, i) => r.classList.toggle('media-ref-on', i === st.index))
  const n = st.list.length
  ui.title.textContent = `${st.title}${n > 1 ? ` — ${String(st.index + 1).padStart(2, '0')}/${String(n).padStart(2, '0')}` : ''}`
  win.classList.toggle('mw-has-info', !!st.entry)
  win.classList.toggle('mw-peek', st.key.startsWith('peek:')) // shown over the full-screen timeline too
  markItem(st.entry)
  win.classList.toggle('mw-no-media', !item)
  renderInfo(st.entry)
  ui.bar.hidden = !item
  ui.stage.hidden = !item
  if (!item) {
    win.querySelector('video')?.pause()
    ui.stage.replaceChildren()
    ui.strip.hidden = true
    st.gesture = false
    if (swap && effectsEnabled()) flicker()
    return
  }
  ui.cap.textContent = item.title || item.alt || ''
  ui.prev.hidden = ui.next.hidden = n < 2
  ui.strip.hidden = n < 2
  if (n > 1) {
    ui.strip.replaceChildren(...st.list.map((m, i) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.dataset.i = i
      b.className = i === st.index ? 'on' : ''
      b.textContent = `${m.type === 'video' ? '▶' : m.type === 'spotify' ? '♪' : ''}${String(i + 1).padStart(2, '0')}`
      return b
    }))
  }

  win.querySelector('video')?.pause()
  const fig = document.createElement('figure')
  fig.className = 'frame mw-frame'
  if (item.type === 'spotify') {
    // a Spotify player: no glitch reveal, it is a live page, not a picture
    const f = document.createElement('iframe')
    f.className = 'mw-spotify'
    f.src = item.src
    f.title = item.title || 'Spotify player'
    f.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture'
    fig.append(f)
  } else if (item.type === 'video') {
    const v = document.createElement('video')
    v.src = item.src + (item.start ? `#t=${item.start}` : '')
    v.controls = true
    v.playsInline = true
    v.preload = 'auto'
    // Videos autoplay. Browsers only allow that muted unless a click brought it
    // up, so scrolled-to and hovered ones start muted (the controls unmute) and
    // clicked ones try for sound, falling back to muted if refused.
    v.autoplay = true
    v.muted = !st.gesture
    v.addEventListener('loadedmetadata', () => {
      v.play().catch(() => {
        v.muted = true
        v.play().catch(() => {})
      })
    }, { once: true })
    if (item.poster) v.poster = item.poster
    if (item.title) v.setAttribute('aria-label', item.title)
    const wrap = document.createElement('span')
    wrap.className = 'vid-wrap'
    wrap.append(v)
    fig.append(wrap)
  } else {
    const img = new Image()
    img.src = item.src
    img.alt = item.alt || ''
    img.decoding = 'async'
    if (item.width && item.height) { img.width = item.width; img.height = item.height }
    const wrap = document.createElement('span')
    wrap.className = 'img-wrap'
    wrap.append(img)
    fig.append(wrap)
  }
  ui.stage.replaceChildren(fig)
  st.gesture = false
  if (swap && effectsEnabled()) flicker()
  if (item.type === 'img' && effectsEnabled()) glitchReveal(ui.stage)
}

// the line in the terminal's timeline list for the entry in the window
function markItem(e) {
  for (const li of term.screen.querySelectorAll('.tml-item-on')) li.classList.remove('tml-item-on')
  if (e) term.screen.querySelector(`.tml-item[data-id="${CSS.escape(e.id)}"]`)?.classList.add('tml-item-on')
}

function flicker() {
  win.classList.remove('mw-swap')
  void win.offsetWidth // restart the swap flicker
  win.classList.add('mw-swap')
}

// what a timeline entry was: kind and dates, its title, the story, the tools,
// and where to go next (the terminal's own text says this for an open project)
const make = (tag, cls, text) => {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}
let infoFor = null
function renderInfo(e) {
  if (e === infoFor) return
  infoFor = e
  ui.info.hidden = !e
  ui.info.replaceChildren()
  ui.info.scrollTop = 0
  if (!e) return
  ui.info.className = `mw-info mw-k-${e.kind}`
  const head = make('div', 'mw-info-head')
  head.append(make('span', 'mw-info-kind', e.kind), make('span', 'mw-info-date', e.label))
  ui.info.append(head, make('h3', 'mw-info-title', e.fullTitle || e.title))
  if (e.job && e.company) ui.info.append(make('div', 'mw-info-sub', `${e.job} · ${e.company}`))
  const parent = e.within && byId.get(e.within)
  if (parent) ui.info.append(make('div', 'mw-info-sub', `↳ during ${parent.short || parent.title}`))
  if (e.description) {
    const desc = make('div', 'mw-info-desc')
    for (const para of e.description.split('\n\n')) desc.append(make('p', '', para))
    ui.info.append(desc)
  }
  if (e.skills?.length) ui.info.append(make('div', 'mw-info-skills', e.skills.join(' · ')))
  const links = make('div', 'mw-info-links')
  if (e.slug) {
    const a = make('a', 'mw-info-primary', '[open project →]')
    a.href = withBase(`/projects/${e.slug}`)
    links.append(a)
  }
  for (const l of e.links || []) {
    const a = make('a', '', `${l.label} ↗`)
    a.href = l.url.startsWith('/') ? withBase(l.url) : l.url
    if (!l.url.startsWith('/')) { a.rel = 'noopener'; a.target = '_blank' }
    links.append(a)
  }
  if (links.childElementCount) ui.info.append(links)
}

function setFull(on) {
  win.classList.toggle('mw-full', on)
  win.querySelector('.tl-max').setAttribute('aria-label', on ? 'back to a window' : 'expand media')
  if (effectsEnabled()) {
    win.classList.remove('mw-swap')
    void win.offsetWidth
    win.classList.add('mw-swap')
  }
  place()
}

// Beside the terminal when the screen has room, else over its top-right corner.
// Phones: across the top.
function place() {
  const s = win.style
  s.left = s.right = s.top = s.width = s.maxHeight = ''
  s.removeProperty('--mw-media-max')
  if (win.classList.contains('mw-full')) return
  const vw = window.innerWidth
  const vh = window.innerHeight
  if (vw <= 640) return // CSS handles phones
  if (document.documentElement.classList.contains('timeline-on')) {
    // over the full-screen timeline (a post pointed at): top right, clear of
    // the contact sheet along the bottom that the pointer is on
    const max = Math.max(220, Math.round(vh * 0.6))
    s.width = '400px'
    s.right = s.top = '16px'
    s.maxHeight = `${max}px`
    s.setProperty('--mw-media-max', `${Math.round(max * 0.6)}px`)
    return
  }
  const r = document.getElementById('term-window')?.getBoundingClientRect()
  const gap = 16
  let top = gap
  let cap = Infinity
  if (r && r.width) {
    const side = vw - r.right - gap * 2
    if (side >= 300) {
      s.width = `${Math.min(520, side)}px`
      s.right = `${gap}px`
      top = Math.max(gap, r.top)
    } else {
      s.width = `${Math.round(Math.min(480, Math.max(280, vw * 0.34)))}px`
      s.right = `${Math.max(12, vw - r.right + 12)}px`
      top = r.top + 44
      cap = vh * 0.62 // over the terminal: leave most of it readable
    }
  } else {
    s.width = '420px'
    s.right = `${gap}px`
  }
  s.top = `${top}px`
  const max = Math.max(220, Math.min(cap, vh - gap - top))
  s.maxHeight = `${max}px`
  // less the title, caption and strip; with an entry's info below, about half
  s.setProperty('--mw-media-max', `${st.entry ? Math.round(max * 0.48) : max - 112}px`)
}
