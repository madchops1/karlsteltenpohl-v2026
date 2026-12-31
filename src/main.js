import { Terminal } from './terminal.js'
import { registerCommands, applyCrtPreference, shrinkTimeline, launchTimeline, closeTimeline, timelineEntries } from './commands.js'
import { initRouter, commandForPath, withBase } from './router.js'
import { initBackdrop, startBackdrop, playFlyer } from './backdrop.js'
import { initBanner3D } from './banner3d.js'
import { initAds } from './ads.js'
import { showAboutPop } from './about-pop.js'
import { initMedia } from './media.js'
import { typewrite, finishActive } from './typewriter.js'

applyCrtPreference()

const term = new Terminal({
  screen: document.getElementById('screen'),
  form: document.getElementById('prompt'),
  input: document.getElementById('prompt-input'),
  scroller: document.getElementById('term-scroll'),
})

registerCommands(term)
initRouter(term)
initMedia(term, { entries: timelineEntries }) // media and timeline entries open beside the terminal, not in it
// behind the terminal: the 3D timeline, or Minesweeper (tabs in the titlebar)
initBackdrop({
  launch: () => launchTimeline(),
  close: () => closeTimeline(),
  expand: () => launchTimeline({ full: true }),
}, { onFlyer: () => startFlyerSession() })

// Returned command output types itself out; frames glitch in when reached.
// Running a new command finishes whatever is still typing.
term.decorate = (node) => typewrite(node, { follow: true, scroller: term.scroller })
// …and shrinks a full-screen 3D timeline back to its window, so a link clicked
// inside it (or the back button) lands on a visible terminal.
term.beforeExec = () => {
  finishActive()
  shrinkTimeline()
}

// Anything with data-cmd (palette chips, the masthead QR badge) runs a command.
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-cmd]')
  if (el) term.exec(el.dataset.cmd, { record: false })
})

// Tap anywhere on the terminal to focus the prompt (synchronously, so iOS
// raises the keyboard) — unless tapping a link/button or selecting text.
document.getElementById('terminal').addEventListener('click', (e) => {
  if (e.target.closest('a, button, input')) return
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed) return
  term.input.focus({ preventScroll: true })
})

// --- minimize the terminal to play the whole background game ---
const restore = document.createElement('button')
restore.id = 'term-restore'
restore.type = 'button'
restore.title = 'restore terminal'
restore.innerHTML = '<span class="tr-dot" aria-hidden="true"></span>guest@karlsteltenpohl.com — zsh'
document.body.appendChild(restore)

const setMinimized = (on) => document.documentElement.classList.toggle('term-min', on)
restore.addEventListener('click', () => setMinimized(false))
// yellow titlebar dot minimizes; green one restores
const tlMin = document.querySelector('.tl-min')
const tlMax = document.querySelector('.tl-max')
if (tlMin) { tlMin.title = 'minimize'; tlMin.addEventListener('click', () => setMinimized(true)) }
if (tlMax) { tlMax.title = 'restore'; tlMax.addEventListener('click', () => setMinimized(false)) }

// --- Konami code → 3D dodge-flyer bonus (↑ ↓ ↑ ↓ ← → ← → B A ⏎) ---
const KONAMI = ['ArrowUp', 'ArrowDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a', 'Enter']
let konamiI = 0
let flyerOn = false
function startFlyerSession() {
  if (flyerOn) return
  const doc = document.documentElement
  if (playFlyer(() => { flyerOn = false; doc.classList.remove('flyer-on'); setMinimized(false) })) {
    flyerOn = true
    doc.classList.add('flyer-on')
    setMinimized(true)
  }
}
window.addEventListener('keydown', (e) => {
  if (flyerOn) return // the flyer owns the keyboard while it runs
  if (document.documentElement.classList.contains('timeline-on')) return // so does the 3D timeline
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (key === KONAMI[konamiI]) {
    if (konamiI >= 8) { e.preventDefault(); e.stopPropagation() } // don't leak B/A/⏎ to the prompt
    konamiI++
    if (konamiI === KONAMI.length) {
      konamiI = 0
      startFlyerSession()
    }
  } else {
    konamiI = key === KONAMI[0] ? 1 : 0
  }
}, true)

// ESC restores a minimized terminal (the flyer handles its own ESC)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !flyerOn && document.documentElement.classList.contains('term-min')) {
    setMinimized(false)
  }
})

// Hydrate: boot sequence — the masthead (title banner + tagline) types itself
// out first, then the route's command runs and its output types in turn.
// Cold project pages get the same boot. typewrite() is instant when effects
// are off, so boot() still runs immediately in that case.
const initial = commandForPath(location.pathname) || 'home'
// /timeline is the home page now: show its URL as /
if (/\/timeline\/?$/.test(location.pathname)) history.replaceState({}, '', withBase('/'))
term.clear()
const boot = () => {
  // Type the boot output WITHOUT follow-scrolling, so a long home listing (or a
  // cold project page) stays pinned at the top instead of scrolling itself down.
  // Interactive commands keep the following decorate, restored right after.
  const decorate = term.decorate
  term.decorate = (node) => typewrite(node, { scroller: term.scroller })
  term.exec(initial, { echo: true, push: false, record: false })
  term.decorate = decorate
  term.scrollToTop()
  // Start the background only after the boot sequence has the stage — keeps
  // its render loop (and the three.js chunk) off the main thread during load.
  const start = () => startBackdrop()
  'requestIdleCallback' in window
    ? requestIdleCallback(start, { timeout: 2500 })
    : setTimeout(start, 1500)
  setTimeout(showAboutPop, 700) // the about window, on every fresh load
  if (!document.documentElement.classList.contains('crt-off')) {
    initAds() // featured-work popups, held back for the first 30s
  }
}
const typeMasthead = () => typewrite(document.getElementById('masthead'), { onDone: boot })
// The inline boot screen (index.html) holds the stage until fonts, the QR and this
// module are in; its promise resolves as the badge flies home. No boot screen
// (no-JS prerender path, crt off, reduced motion): go straight away.
const landed = window.__bootReady ? window.__bootReady() : Promise.resolve()

// The live 3D logo loads behind the boot screen and decodes in as the badge lands.
// Until then the static banner is held back (and skipped by the typewriter); it
// fades in instead if the 3D one can't start (no WebGL, too slow).
const html = document.documentElement
if (!html.classList.contains('crt-off') && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  html.classList.add('banner-pending')
  document.querySelectorAll('.mast-home .banner').forEach((b) => { b.dataset.twSkip = '' })
  const reveal = () => html.classList.remove('banner-pending')
  // either way the hold ends: when the 3D one runs it hides the static banner
  // itself, and the static one is back if the 3D one stops later (crt off)
  initBanner3D({ when: landed }).then(reveal, reveal)
  landed.then(() => setTimeout(() => { if (!document.querySelector('.mast-home.banner-3d')) reveal() }, 1500))
}
landed.then(typeMasthead)
