// What plays behind the terminal: the 3D timeline (the default) or Minesweeper.
// Tabs at the right end of the terminal's titlebar switch between them, and
// the choice is remembered. A third tab, flyer, launches the wireframe-coaster
// bonus game (the same thing the Konami code starts); it is not a remembered mode. The timeline falls back to Minesweeper when it
// cannot run (no WebGL, reduced motion); `crt off` hides both.
import { initBackground, setBackgroundEnabled, startFlyer } from './background.js'
import { effectsEnabled } from './glitch.js'

const KEY = 'bg-mode'
const MODES = { timeline: 'timeline', mines: 'minesweeper' }

let mode = MODES[localStorage.getItem(KEY)] ? localStorage.getItem(KEY) : 'timeline'
let showing = null // what is actually up: 'timeline' | 'mines' | null
let started = false
let token = 0
let timeline = null // { launch, close, expand }
let tabs = null
let launchFlyer = null // main.js owns the flyer session (keyboard, minimized terminal)

export function initBackdrop(timelineApi, { onFlyer } = {}) {
  timeline = timelineApi
  launchFlyer = onFlyer || null
  const bar = document.getElementById('term-titlebar')
  if (!bar) return
  tabs = document.createElement('nav')
  tabs.id = 'bg-tabs'
  tabs.setAttribute('aria-label', 'background')
  for (const [key, label] of Object.entries(MODES)) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.mode = key
    b.textContent = label
    b.addEventListener('click', () => {
      // the timeline tab, once it is showing, opens it full screen
      if (key === 'timeline' && showing === 'timeline') timeline.expand()
      else setBackdrop(key)
    })
    tabs.append(b)
  }
  if (launchFlyer) {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.action = 'flyer'
    b.textContent = 'flyer'
    b.title = 'fly the wireframe coaster (or ↑↓↑↓←→←→ B A ⏎)'
    b.setAttribute('aria-pressed', 'false')
    b.addEventListener('click', () => {
      b.blur() // so a later Space / Enter doesn't click it again
      launchFlyer()
    })
    tabs.append(b)
  }
  bar.append(tabs)
  render()
}

// called once the boot sequence has the stage
export function startBackdrop() {
  started = true
  return apply()
}

export function setBackdrop(next) {
  if (!MODES[next]) return
  mode = next
  localStorage.setItem(KEY, next)
  return apply()
}

export const backdropShowing = () => showing

// re-read the effects setting (`crt on|off`)
export function refreshBackdrop() {
  return apply()
}

// The Konami flyer lives on the Minesweeper canvas: borrow it for the run,
// then put the chosen background back.
export function playFlyer(onExit) {
  if (!started || !effectsEnabled()) return false
  const was = showing
  if (showing !== 'mines') showMines()
  const ok = startFlyer(() => {
    onExit?.()
    if (was !== 'mines') apply()
  })
  if (!ok && was !== 'mines') apply()
  return ok
}

function showMines() {
  timeline?.close()
  setBackgroundEnabled(true)
  initBackground()
  showing = 'mines'
}

async function apply() {
  if (!started) return
  const my = ++token
  const crtOff = document.documentElement.classList.contains('crt-off')
  if (crtOff) {
    timeline?.close()
    setBackgroundEnabled(false)
    showing = null
  } else if (mode === 'timeline' && effectsEnabled() && timeline) {
    if (showing !== 'timeline') {
      setBackgroundEnabled(false)
      const ok = await timeline.launch()
      if (my !== token) return // switched again while three.js loaded
      if (ok) showing = 'timeline'
      else showMines()
    }
  } else if (showing !== 'mines') {
    showMines()
  }
  render()
}

function render() {
  if (!tabs) return
  const current = showing || mode
  tabs.hidden = document.documentElement.classList.contains('crt-off')
  for (const b of tabs.children) {
    if (b.dataset.action === 'flyer') { b.hidden = !effectsEnabled(); continue }
    const on = b.dataset.mode === current
    b.setAttribute('aria-pressed', String(on))
    b.title = on && b.dataset.mode === 'timeline' ? 'explore the timeline' : `${MODES[b.dataset.mode]} in the background`
  }
}
