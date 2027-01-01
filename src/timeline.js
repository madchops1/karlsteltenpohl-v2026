// 3D timeline: the whole story as a horizontal infographic that builds itself.
// Time runs left to right on a board seen from above and in front. Every role
// (amber, in front of the year axis, nearest you) and project (green, behind
// it) is a block as long as it lasted; a moment is a block behind it too — a
// sliver with its caption trailing after it when it has no end date. A moment
// with an image carries it as a picture card standing on its block, and one
// that belongs to a role ("within") is tied to that role's block by a line
// across the board. A summit is a mountain (in the skyline's range behind the
// board when its peak is there, see skyline.js). A globe in the corner turns to
// wherever home was at that point, a line following each move. A playhead
// marks "when" you are: everything to its left is built, everything to its
// right has not happened yet — so moving through the years grows the picture,
// while the readout (year, current title, running totals) and the cumulative
// line on the back wall keep score. Scroll / drag / arrow keys move through
// time; the scrubber jumps. Along the near edge lies a contact sheet of every
// Instagram post, each standing at its date: point at one and the side window
// (media.js) shows it, video and all.
//
// Loaded on demand: the site's background behind the terminal, and full-screen
// over it when you click in.
// The entries come from src/timeline-data.js; nothing here is content.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { mesh as topoMesh } from 'topojson-client'
import landTopo from 'world-atlas/land-110m.json'
import { withBase } from './router.js'
import { STORY_START, parseDate } from './timeline-data.js'
import { getFocus, onFocus, setFocus, setPeek } from './focus.js'
import instagram from './data/instagram.json'
import { drawSkillIcon, skillColor } from './skill-icons.js'
import { createSkyline, peakInBackdrop } from './skyline.js'
import './styles/timeline.css'

const MONO = "'JetBrains Mono', ui-monospace, monospace"
const BG = 0x030503
const KIND = {
  role: { hex: '#ffb000', label: 'role', plural: 'roles' },
  consulting: { hex: '#ff6ad5', label: 'consulting', plural: 'consulting' },
  education: { hex: '#b79bff', label: 'education', plural: 'education' },
  project: { hex: '#33ff33', label: 'project', plural: 'projects' },
  moment: { hex: '#6fe9ff', label: 'moment', plural: 'moments' },
  summit: { hex: '#e8f0ff', label: 'summit', plural: 'summits' },
  life: { hex: '#ff8a5c', label: 'life', plural: 'life' },
}

// board layout, world units: x = time, z = depth (negative is away from you)
const YEAR_W = 20
const ROW = 4.3 // pitch between stacked rows in a lane
const BAR_D = 3 // block depth
const BAR_H = 2.3 // block height
const LANE0 = 5.6 // first row sits this far from the year axis
const BACK = -24 // back wall (cumulative chart)
const FRONT = 36 // near edge of the board
const LABEL_H = 1.8 // labels lie on the blocks' top faces, where no row hides them
const LABEL_PX = 64 // label canvas height
const POINT_TAG_W = 34 // longest caption beside a moment with no duration
const TAG_GAP = 0.7 // between that moment's block and its caption
const ZOOM_OUT = 0.6 // the camera ends this much farther out once every entry is on the board
const BAR_GAP = 0.45 // clear space before a block that starts where the last one in its row ends
const CARD_W = 5.2 // picture card standing on a moment's block
const CARD_H = 3.9
const CARD_TILT = 0.5 // leaned back to face the camera
const CARD_RISE = [1.5, 5.9] // post heights; they alternate so close dates do not overlap
const PEAK_R = 5 // a summit is a mountain on the board: its footprint…
const PEAK_GAP = 5.6 // …how far apart peaks climbed close together stand, so they join into a range…
const peakHeight = (ft) => 4.6 + (clamp(ft, 14000, 14440) - 14000) / 110 // …and how tall, from its elevation
const IG_T = 3 // an Instagram post's tile on the contact sheet…
const IG_GAP = 0.25 // …the space between two in a row…
const IG_PITCH = 3.3 // …between rows…
const IG_ROWS = 2 // …how many rows an account's lane may use (a busy week spills to the right)…
const IG_LANE_GAP = 1.8 // …the space between two accounts' lanes…
const IG_LEAN = 0.95 // …and how far up off the floor a tile leans, to face the camera
const IG_HEX = '#ffd84d'
const POINT_KINDS = ['moment', 'summit', 'life'] // drawn as a sliver with a caption when they have no duration

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

let instance = null

export function isTimelineOpen() {
  return !!instance && instance.open
}
export function closeTimeline() {
  if (instance) instance.close()
}
// from the full screen back to the background (it keeps playing behind the terminal)
export function shrinkTimeline() {
  if (instance && instance.full) instance.setFull(false)
}
// Resolves true once the 3D view is up, false if WebGL is unavailable.
export async function openTimeline(entries, opts = {}) {
  if (!instance) {
    try {
      instance = await createTimeline(entries, opts.places || [], opts.offices || {})
    } catch (err) {
      console.warn('timeline: 3D view unavailable —', err)
      document.getElementById('timeline')?.remove()
      return false
    }
  }
  instance.show(opts)
  return true
}

// ---------- layout ----------
function layout(source) {
  const entries = source.map((e) => ({ ...e }))
  const first = Math.floor(entries[0].start)
  const today = new Date()
  const nowT = Math.max(
    today.getFullYear() + (today.getMonth() + today.getDate() / 31) / 12,
    entries[entries.length - 1].start + 0.25
  )
  const X = (t) => (t - first) * YEAR_W
  const total = X(nowT)

  // where each entry sits and how long it runs. Year-only dates cover the whole
  // year, so "2016" is a one-year block and "2016–2018" runs to the end of 2018.
  // a moment "within" a role hangs off that role
  const byId = new Map(entries.map((e) => [e.id, e]))
  for (const e of entries) e.kids = []
  for (const e of entries) {
    e.parent = (e.within && byId.get(e.within)) || null
    if (e.parent) e.parent.kids.push(e)
  }

  for (const e of entries) {
    // a peak in a skyline's range is drawn there (skyline.js): on the board it
    // is a moment like any other
    e.inRange = !!e.peak && peakInBackdrop(e.peak.name)
    e.x0 = X(e.start)
    const endT = e.present ? nowT : Number.isInteger(e.end) ? e.end + 1 : e.end
    e.x1 = Math.min(total, Math.max(X(endT), e.x0 + YEAR_W / 12))
    // a moment with no duration is a sliver of a block, too short to carry its
    // own label: the caption trails after it instead
    e.point = POINT_KINDS.includes(e.kind) && !e.present && Math.abs(e.end - e.start) < 0.01
    // a moment with an image, or one that belongs to a role, stands a card on
    // its block that carries its name: no caption to make room for
    e.carded = (e.kind === 'moment' || e.kind === 'life') && (!!e.image || !!e.parent)
    if (e.point && !e.carded) e.tagW = fitLabel(e.short || e.title, POINT_TAG_W).w
  }

  // stops: where the playhead rests for each entry. Entries that share a start
  // year are spread through the later part of it, so each gets its own stop and
  // is already mostly built when you land on it.
  let prev = -Infinity
  for (let y = first; y <= Math.floor(nowT); y++) {
    const mine = entries.filter((e) => Math.floor(e.start) === y)
    mine.forEach((e, k) => {
      const d = X(y) + (0.3 + 0.65 * ((k + 0.5) / mine.length)) * YEAR_W
      e.d = Math.min(total, Math.max(d, e.x0 + 1, prev + 0.8))
      prev = e.d
    })
  }

  // rows: overlapping blocks stack away from the axis. Projects and moments
  // that lasted sit behind it; roles, consulting and education share the lane
  // in front of it, nearest the viewer.
  const rows = { back: [], front: [] }
  let range = null // the last summit placed: the next one may stand beside it
  for (const e of entries) {
    if (e.peak && !e.inRange) {
      // a summit is a mountain, wider than its date. One climbed soon after
      // another stands next to it in the same row, so a season reads as a range.
      const mx = (e.x0 + e.x1) / 2
      if (range && mx < range.mx + PEAK_R * 2) {
        e.mx = Math.max(mx, range.mx + PEAK_GAP)
        e.row = range.row
      } else {
        e.mx = mx
        e.row = rows.back.findIndex((end) => end <= mx - PEAK_R + 0.01)
        if (e.row === -1) e.row = rows.back.length
      }
      range = { mx: e.mx, row: e.row }
      rows.back[e.row] = e.mx + PEAK_R + 0.5
      e.front = false
      e.z = -(LANE0 + e.row * ROW)
      continue
    }
    // (a moment that belongs to a role goes where its role is)
    const front = e.parent ? e.parent.front : e.kind !== 'project' && !POINT_KINDS.includes(e.kind)
    e.front = front
    const taken = rows[front ? 'front' : 'back']
    let row = taken.findIndex((end) => end <= e.x0 + 0.01)
    if (row === -1) row = taken.length
    // a trailing caption needs its stretch of the row kept clear as well
    taken[row] = e.point && !e.carded ? e.x1 + TAG_GAP + e.tagW + 1 : e.x1 + (e.carded ? 0.5 : 0)
    e.row = row
    const sign = front ? 1 : -1
    e.z = sign * (LANE0 + row * ROW)
  }
  // a block that runs into the next one in its row stops a little short, so
  // the two read as separate blocks. Only the drawn length is trimmed: x1 (and
  // the playhead timing built on it) keeps the real end date.
  const lanes = new Map()
  for (const e of entries) {
    e.trim = 0
    if (e.peak && !e.inRange) continue
    const key = `${e.front}:${e.row}`
    if (!lanes.has(key)) lanes.set(key, [])
    lanes.get(key).push(e)
  }
  for (const lane of lanes.values()) {
    lane.sort((a, b) => a.x0 - b.x0)
    for (let i = 0; i + 1 < lane.length; i++) {
      const e = lane[i]
      const room = lane[i + 1].x0 - e.x1
      if (room < BAR_GAP) e.trim = Math.min(BAR_GAP - room, (e.x1 - e.x0) * 0.5)
    }
  }
  return { entries, first, nowT, total, X }
}

// ---------- canvas text ----------
const LABEL_FONT = `700 ${Math.round(LABEL_PX * 0.7)}px ${MONO}`
const LABEL_UNIT_PX = LABEL_PX / LABEL_H // canvas px per world unit

// the text as it will be drawn (cut with an ellipsis to fit maxW world units)
// and the width it takes, in canvas px and world units
function fitLabel(text, maxW = Infinity) {
  const probe = document.createElement('canvas').getContext('2d')
  probe.font = LABEL_FONT
  let str = text
  while (str.length > 3 && probe.measureText(str).width > maxW * LABEL_UNIT_PX) str = str.slice(0, -2).trimEnd() + '…'
  const px = Math.max(8, Math.ceil(probe.measureText(str).width) + 4)
  return { str, px, w: px / LABEL_UNIT_PX }
}

function makeLabel(text, { color = '#ffffff', maxW = Infinity } = {}) {
  const font = LABEL_FONT
  const unitPx = LABEL_UNIT_PX
  const { str, px } = fitLabel(text, maxW)
  const canvas = document.createElement('canvas')
  canvas.width = px
  canvas.height = LABEL_PX
  const ctx = canvas.getContext('2d')
  ctx.font = font
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(str, 2, LABEL_PX / 2 + 2)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const w = canvas.width / unitPx
  // anchored at its left edge so it can be revealed left → right
  const geo = new THREE.PlaneGeometry(w, LABEL_H)
  geo.translate(w / 2, 0, 0)
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.userData.w = w
  return mesh
}

function textPlane(text, { w, h, px = 120, color = '#33ff33', k = 1.25 }) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = Math.round((512 * h) / w)
  const ctx = canvas.getContext('2d')
  ctx.font = `700 ${px}px ${MONO}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, 256, canvas.height / 2 + px * 0.04)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 8
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  })
  mat.color.setScalar(k)
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat)
}

function segments(points, color, opacity = 1) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, toneMapped: false })
  return new THREE.LineSegments(geo, mat)
}

// ---------- the view ----------
async function createTimeline(source, places, offices) {
  const L = layout(source)
  const { entries, total, X } = L
  const lastYear = Math.floor(L.nowT)
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  // --- DOM shell ---
  const root = document.createElement('div')
  root.id = 'timeline'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', '3D timeline')
  root.tabIndex = -1
  root.innerHTML = `
    <div class="tml-top">
      <div class="tml-brand"><span class="tml-brand-name">karl steltenpohl</span><span class="tml-dim"> // timeline</span></div>
      <div class="tml-actions">
        <button type="button" class="tml-play">[▶ play]</button>
        <button type="button" class="tml-close" aria-label="back to the background">[× close]</button>
      </div>
    </div>
    <div class="tml-readout">
      <div class="tml-year" aria-hidden="true"></div>
      <div class="tml-now" aria-hidden="true"></div>
      <div class="tml-stats" aria-hidden="true"></div>
      <div class="tml-tray" role="group" aria-label="proficiencies so far"></div>
    </div>
    <div class="tml-place" aria-hidden="true" hidden></div>
    <div class="tml-tip" aria-hidden="true" hidden></div>
    <div class="tml-help" aria-hidden="true">scroll · drag · ← → &nbsp;to move through time &nbsp;·&nbsp; esc to close</div>
    <aside class="tml-panel" aria-live="polite" hidden></aside>
    <div class="tml-bottom">
      <div class="tml-filters" role="group" aria-label="show"></div>
      <div class="tml-scrub" role="slider" tabindex="0" aria-label="position in time"
           aria-valuemin="${L.first}" aria-valuemax="${lastYear}">
        <div class="tml-scrub-track"></div>
        <div class="tml-scrub-head"></div>
      </div>
    </div>`
  document.body.appendChild(root)
  const $ = (sel) => root.querySelector(sel)
  const yearEl = $('.tml-year')
  const nowEl = $('.tml-now')
  const statsEl = $('.tml-stats')
  const panel = $('.tml-panel')
  const scrub = $('.tml-scrub')
  const scrubHead = $('.tml-scrub-head')
  const playBtn = $('.tml-play')

  // --- renderer ---
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
  renderer.setClearColor(BG, 1)
  renderer.domElement.className = 'tml-canvas'
  root.prepend(renderer.domElement)

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 2000)
  // the city behind the board is a scene of its own, drawn first (see skyline.js)
  const skyline = createSkyline({
    renderer,
    entries,
    places: places.map((p) => ({ ...p, x: X(p.t) })),
    offices,
    back: BACK,
    mono: MONO,
    reduceMotion,
  })
  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(skyline.scene, skyline.camera))
  const boardPass = new RenderPass(scene, camera)
  boardPass.clear = false
  boardPass.clearDepth = true
  composer.addPass(boardPass)
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.5, 0.9))
  composer.addPass(new OutputPass())

  // labels need the site font in the canvas, not a fallback
  await document.fonts.load(`700 44px ${MONO}`).catch(() => {})

  // --- the board: year lines, row lines, axis. It grows to fit what has been
  // built: right with the playhead, back as rows stack up behind the axis, and
  // forward as roles and badges fill the near lane. `edge` is where it ends now
  // (eased toward what it has to hold); the back wall, the playhead and the
  // skyline stand on its far edge.
  const X_MIN = -3 * YEAR_W
  const X_MAX = total + 4 * YEAR_W
  const EDGE_MIN = { back: -(LANE0 + ROW), front: LANE0 + ROW, right: X_MIN + 3 * YEAR_W }
  const edge = { ...EDGE_MIN }
  const board = (() => {
    const lines = (cap, color) => {
      const arr = new Float32Array(cap * 6)
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3))
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, toneMapped: false }))
      l.frustumCulled = false
      scene.add(l)
      return { l, arr, cap, n: 0 }
    }
    const faint = lines(1200, new THREE.Color(0.015, 0.13, 0.03))
    const strong = lines(200, new THREE.Color(0.04, 0.34, 0.07))
    const axis = lines(2, new THREE.Color('#33ff33').multiplyScalar(1.4))
    const base = lines(2, new THREE.Color(0.05, 0.4, 0.09)) // the back wall's foot
    const nowLine = lines(1, new THREE.Color('#ffb000').multiplyScalar(1.3))
    nowLine.l.material.opacity = 0.8
    const all = [faint, strong, axis, base, nowLine]
    const seg = (b, x0, y0, z0, x1, y1, z1) => {
      if (b.n < b.cap) b.arr.set([x0, y0, z0, x1, y1, z1], b.n++ * 6)
    }
    const Q = YEAR_W / 4
    let drawn = ''
    return {
      draw({ back, front, right }) {
        const key = `${back.toFixed(2)}|${front.toFixed(2)}|${right.toFixed(2)}`
        if (key === drawn) return
        drawn = key
        for (const b of all) b.n = 0
        // a line every quarter, every year a bright one, up to the right edge
        for (let k = Math.ceil(X_MIN / Q); k * Q <= right + 1e-6; k++) {
          seg(((k % 4) + 4) % 4 === 0 ? strong : faint, k * Q, 0, back, k * Q, 0, front)
        }
        seg(faint, right, 0, back, right, 0, front)
        // rows, on the lattice out from the axis, and both edges
        for (let z = -ROW; z > back; z -= ROW) seg(faint, X_MIN, 0, z, right, 0, z)
        for (let z = ROW; z < front; z += ROW) seg(faint, X_MIN, 0, z, right, 0, z)
        seg(faint, X_MIN, 0, front, right, 0, front)
        seg(base, X_MIN, 0, back, right, 0, back)
        seg(axis, X_MIN, 0.03, 0, right, 0.03, 0)
        if (right >= total) seg(nowLine, total, 0.04, back, total, 0.04, front)
        for (const b of all) {
          b.l.geometry.attributes.position.needsUpdate = true
          b.l.geometry.setDrawRange(0, b.n * 2)
        }
      },
    }
  })()
  // the back wall and what stands on it, built at BACK and carried to the far edge
  const wall = new THREE.Group()
  scene.add(wall)

  // --- year numerals, lying on the axis lane; they light up as time reaches them ---
  const yearMarks = []
  for (let y = L.first; y <= lastYear; y++) {
    const m = textPlane(String(y), { w: 11, h: 4.2, px: 150 })
    m.rotation.x = -Math.PI / 2
    m.position.set(X(y) + 6.2, 0.04, 0.3)
    scene.add(m)
    yearMarks.push({ x: X(y), mesh: m, mat: m.material, lit: -1 })
  }

  // --- "now": where the story currently ends ---
  let nowMarks // shown once the board reaches them
  {
    const c = new THREE.Color('#ffb000').multiplyScalar(1.3)
    const post = segments([total, 0, BACK, total, 12, BACK], c, 0.8)
    const now = textPlane('NOW', { w: 9, h: 3.2, px: 150, color: '#ffb000', k: 1.6 })
    now.position.set(total, 14, BACK)
    wall.add(post, now)
    const more = textPlane('to be continued_', { w: 30, h: 3, px: 46, k: 0.9 })
    more.rotation.x = -Math.PI / 2
    more.position.set(total + 18, 0.04, 0.2)
    scene.add(more)
    nowMarks = [post, now, more]
  }

  // --- blocks: roles, projects, moments ---
  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  unitBox.translate(0.5, 0.5, 0) // grows rightward from its start, upward from the floor
  const unitEdges = new THREE.EdgesGeometry(unitBox)
  const pickables = []

  // a moment's card: its image under a caption, or — with no image — its
  // name as the picture
  function cardTexture(e) {
    const W = 512
    const H = 384
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    const name = e.short || e.title
    // break `text` into at most `max` lines of `width`, shrinking the type until it fits
    const wrap = (text, width, px, max) => {
      for (; px > 22; px -= 4) {
        ctx.font = `700 ${px}px ${MONO}`
        const lines = []
        for (const word of text.split(' ')) {
          const last = lines[lines.length - 1]
          if (last && ctx.measureText(`${last} ${word}`).width <= width) lines[lines.length - 1] = `${last} ${word}`
          else lines.push(word)
        }
        if (lines.length <= max && lines.every((l) => ctx.measureText(l).width <= width)) return { lines, px }
      }
      return { lines: [text], px }
    }
    const paint = (img) => {
      ctx.fillStyle = '#04161b'
      ctx.fillRect(0, 0, W, H)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      if (img) {
        const s = Math.max(W / img.naturalWidth, H / img.naturalHeight)
        const w = img.naturalWidth * s
        const h = img.naturalHeight * s
        ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h)
        const shade = ctx.createLinearGradient(0, H - 170, 0, H)
        shade.addColorStop(0, 'rgba(3, 12, 15, 0)')
        shade.addColorStop(0.6, 'rgba(3, 12, 15, 0.9)')
        shade.addColorStop(1, 'rgba(3, 12, 15, 0.97)')
        ctx.fillStyle = shade
        ctx.fillRect(0, H - 170, W, 170)
        const { lines, px } = wrap(name, W - 48, 74, 1)
        ctx.font = `700 ${px}px ${MONO}`
        ctx.fillStyle = '#d9faff'
        ctx.fillText(lines[0], 24, H - 28)
      } else {
        // scanlines, a diamond, the date, then the name large
        ctx.fillStyle = 'rgba(111, 233, 255, 0.05)'
        for (let y = 0; y < H; y += 8) ctx.fillRect(0, y, W, 3)
        ctx.strokeStyle = ctx.fillStyle = '#6fe9ff'
        ctx.lineWidth = 5
        ctx.beginPath()
        ctx.moveTo(52, 40)
        ctx.lineTo(74, 62)
        ctx.lineTo(52, 84)
        ctx.lineTo(30, 62)
        ctx.closePath()
        ctx.stroke()
        ctx.font = `700 34px ${MONO}`
        ctx.fillText(e.label, 96, 74)
        const { lines, px } = wrap(name, W - 60, 86, 3)
        ctx.font = `700 ${px}px ${MONO}`
        ctx.fillStyle = '#e6fcff'
        const lh = px * 1.12
        const y0 = 110 + (H - 110 - 30 - lines.length * lh) / 2 + px * 0.82
        lines.forEach((l, k) => ctx.fillText(l, 30, y0 + k * lh))
      }
      tex.needsUpdate = true
    }
    paint(null)
    if (e.image) {
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => paint(img)
      img.src = withBase(e.image.src)
    }
    return tex
  }
  const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H)
  cardGeo.translate(0, CARD_H / 2, 0) // stands on its lower edge
  const cardEdges = new THREE.EdgesGeometry(cardGeo)
  let cards = 0
  function addCard(e) {
    e.rise = CARD_RISE[cards++ % CARD_RISE.length]
    e.up = 0
    e.group = new THREE.Group()
    e.group.position.set(e.x0 + Math.min(e.len, CARD_W) / 2, BAR_H, e.z)
    e.group.visible = false
    e.lineMat = new THREE.LineBasicMaterial({ transparent: true, toneMapped: false })
    const postGeo = new THREE.BufferGeometry()
    postGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, e.rise, 0], 3))
    e.card = new THREE.Group()
    e.card.position.y = e.rise
    e.card.rotation.x = -CARD_TILT
    e.cardMat = new THREE.MeshBasicMaterial({ map: cardTexture(e), transparent: true, toneMapped: false, side: THREE.DoubleSide })
    const face = new THREE.Mesh(cardGeo, e.cardMat)
    face.userData.entry = e
    e.card.add(face, new THREE.LineSegments(cardEdges, e.lineMat))
    e.group.add(new THREE.LineSegments(postGeo, e.lineMat), e.card)
    scene.add(e.group)
    pickables.push(face)
  }
  // the line from a moment to the role it happened in, flat on the board
  function addTether(e) {
    const p = e.parent
    const x = e.x0 + 0.05
    const side = Math.sign(p.z - e.z) || 1
    e.tether = segments([x, 0.06, e.z + side * (BAR_D / 2), x, 0.06, p.z - side * (BAR_D / 2)], e.base)
    e.tether.visible = false
    scene.add(e.tether)
  }

  // a summit is a low-poly mountain that rises out of the board on the day it
  // was climbed: dark rock, a snow cap that catches the bloom, every ridge
  // drawn as a line, and a beacon on top while it is the one in focus. Its
  // height follows the peak's elevation and its shape is seeded by its name,
  // so each peak is its own and the same on every visit.
  function addMountain(e) {
    const H = peakHeight(e.peak.elevation)
    let seed = [...e.peak.name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296
    const SEG = 9
    const RINGS = 4
    const rings = []
    for (let j = 0; j < RINGS; j++) {
      const t = j / RINGS
      rings.push(Array.from({ length: SEG }, (_, i) => {
        const a = ((i + (j % 2) / 2) / SEG) * Math.PI * 2 + (rnd() - 0.5) * 0.35
        const r = PEAK_R * (1 - t) ** 1.05 * (0.8 + rnd() * 0.4)
        return [Math.cos(a) * r, j ? H * t * (0.85 + rnd() * 0.3) : 0, Math.sin(a) * r * 0.7]
      }))
    }
    const apex = [(rnd() - 0.5) * 0.5, H, (rnd() - 0.5) * 0.4]
    const snowline = H * (0.52 + rnd() * 0.1)
    const pos = []
    const col = []
    const light = new THREE.Vector3(-0.45, 0.7, 0.55).normalize()
    const [a3, b3, c3, n3] = [0, 1, 2, 3].map(() => new THREE.Vector3())
    const tri = (a, b, c) => {
      a3.fromArray(a); b3.fromArray(b); c3.fromArray(c)
      n3.subVectors(b3, a3).cross(c3.clone().sub(a3)).normalize()
      const mid = a3.clone().add(b3).add(c3).divideScalar(3)
      if (n3.x * mid.x + n3.z * mid.z < 0) n3.negate() // faces look outward
      const lit = 0.3 + 0.7 * Math.max(0, n3.dot(light))
      const snow = mid.y > snowline
      const rgb = snow ? [0.88 * lit, 0.94 * lit, 1.0 * lit] : [0.12 * lit, 0.19 * lit, 0.3 * lit]
      pos.push(...a, ...b, ...c)
      col.push(...rgb, ...rgb, ...rgb)
    }
    for (let j = 0; j < RINGS; j++) {
      for (let i = 0; i < SEG; i++) {
        const k = (i + 1) % SEG
        if (j === RINGS - 1) { tri(rings[j][i], rings[j][k], apex); continue }
        // the rings are staggered, so each band is a zigzag of triangles
        const up = rings[j + 1]
        const [u0, u1] = j % 2 ? [up[i], up[k]] : [up[(i + SEG - 1) % SEG], up[i]]
        tri(rings[j][i], rings[j][k], u1)
        tri(rings[j][i], u1, u0)
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    e.rockMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false })
    e.ridgeMat = new THREE.LineBasicMaterial({ transparent: true, toneMapped: false })
    e.beaconMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0, toneMapped: false })
    const rock = new THREE.Mesh(geo, e.rockMat)
    rock.userData.entry = e
    const beacon = segments([apex[0], H, apex[2], apex[0], H + 9, apex[2]], e.base)
    beacon.material = e.beaconMat
    e.mountain = new THREE.Group()
    e.mountain.add(rock, new THREE.LineSegments(new THREE.EdgesGeometry(geo, 1), e.ridgeMat), beacon)
    e.mountain.position.set(e.mx, 0, e.z)
    e.mountain.visible = false
    e.risen = 0
    // its name and height on a plate over the summit, shown while it is in focus
    e.plate = makeLabel(e.short)
    e.plate.position.set(e.mx - e.plate.userData.w / 2, H * 1.22 + 2.2, e.z)
    e.plate.rotation.x = -CARD_TILT
    e.plate.visible = false
    scene.add(e.mountain, e.plate)
    pickables.push(rock)
  }

  for (const e of entries) {
    const base = new THREE.Color(KIND[e.kind].hex)
    e.base = base
    e.focus = 0
    e.live = 0
    const len = e.x1 - e.x0 - e.trim
    e.len = len
    // +x, -x, top, bottom, front, back — shaded by face so the form reads
    e.mSide = new THREE.MeshBasicMaterial({ toneMapped: false })
    e.mTop = new THREE.MeshBasicMaterial({ toneMapped: false })
    e.mFront = new THREE.MeshBasicMaterial({ toneMapped: false })
    e.mesh = new THREE.Mesh(unitBox, [e.mSide, e.mSide, e.mTop, e.mSide, e.mFront, e.mSide])
    e.mesh.position.set(e.x0, 0, e.z)
    e.mesh.userData.entry = e
    e.edgeMat = new THREE.LineBasicMaterial({ transparent: true, toneMapped: false })
    e.mesh.add(new THREE.LineSegments(unitEdges, e.edgeMat))
    scene.add(e.mesh)
    pickables.push(e.mesh)
    // white in the texture, tinted per frame: light on a dim block, dark on a lit one
    e.tag = e.point
      ? makeLabel(e.short || e.title, { maxW: POINT_TAG_W })
      : makeLabel(e.short || e.title, { maxW: Math.max(3, len - 1.2) })
    e.tag.rotation.x = -Math.PI / 2
    e.tag.position.set(e.point ? e.x1 + TAG_GAP : e.x0 + 0.6, BAR_H + 0.04, e.z + 0.1)
    e.shown = 0
    scene.add(e.tag)
    if (e.carded) addCard(e)
    if (e.parent) addTether(e)
    if (e.peak && !e.inRange) addMountain(e)
  }
  // outline of the focused block's full extent, so you can see where it ends
  const ghost = new THREE.LineSegments(unitEdges, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.4, toneMapped: false }))
  ghost.visible = false
  scene.add(ghost)

  // --- Social posts (Instagram, X): a contact sheet along the near edge. Every post is a tile
  // cut from one atlas texture (social/instagram_timeline.py), all in a single
  // mesh ordered by date, so "built up to the playhead" is just a draw range.
  let gramOn = true
  let hoverPost = null
  const gram = (() => {
    const A = instagram.atlas
    const list = (instagram.posts || [])
      .map((p) => ({ ...p, at: clamp(X(parseDate(p.date) ?? NaN), 0, total) }))
      .filter((p) => Number.isFinite(p.at))
      .sort((a, b) => a.at - b.at)
    if (!list.length || !A) return null
    const uvOf = (tile) => {
      const c = tile % A.cols
      const r = Math.floor(tile / A.cols)
      const e = 0.5 / A.tile // half a pixel in, so a neighbour never bleeds
      return [(c + e) / A.cols, (c + 1 - e) / A.cols, 1 - (r + 1 - e) / A.rows, 1 - (r + e) / A.rows] // u0 u1 v0 v1
    }
    // a lane to each account, oldest account nearest the timeline; within its lane
    // a post takes the row that puts it nearest its date
    const site = (p) => (p.source === 'x' ? 'x' : 'instagram')
    const lanes = new Map()
    for (const p of list) {
      const key = `${site(p)}/${p.account}`
      let lane = lanes.get(key)
      if (!lane) lanes.set(key, (lane = { first: p, rows: 0, rowEnd: new Array(IG_ROWS).fill(-Infinity) }))
      const { rowEnd } = lane
      let row = 0
      for (let r = 1; r < IG_ROWS; r++) if (Math.max(p.at, rowEnd[r]) < Math.max(p.at, rowEnd[row]) - 1e-6) row = r
      p.x = Math.max(p.at, rowEnd[row])
      p.row = row
      p.lane = lane
      rowEnd[row] = p.x + IG_T + IG_GAP
      lane.rows = Math.max(lane.rows, row + 1)
    }
    let depth = 0
    for (const lane of lanes.values()) {
      lane.z = depth
      depth += lane.rows * IG_PITCH + IG_LANE_GAP
    }
    depth += 2 - IG_LANE_GAP
    const up = IG_T * Math.sin(IG_LEAN)
    const back = IG_T * Math.cos(IG_LEAN)
    const xyz = new Float32Array(list.length * 18)
    const uvs = new Float32Array(list.length * 12)
    list.forEach((p, i) => {
      p.z = p.lane.z + p.row * IG_PITCH
      const [u0, u1, v0, v1] = uvOf(p.tile)
      const x1 = p.x + IG_T
      xyz.set([p.x, 0, p.z, x1, 0, p.z, x1, up, p.z - back, p.x, 0, p.z, x1, up, p.z - back, p.x, up, p.z - back], i * 18)
      uvs.set([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], i * 12)
    })
    const tex = new THREE.TextureLoader().load(withBase(A.src))
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(xyz, 3))
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
    geo.setDrawRange(0, 0)
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false })
    mat.color.setScalar(0.55) // under the bloom's threshold; the one pointed at is lit
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    // the one pointed at: the same tile, larger and lit, with a frame
    const hotGeo = new THREE.PlaneGeometry(IG_T, IG_T)
    hotGeo.translate(0, IG_T / 2, 0)
    const hot = new THREE.Group()
    const hotFace = new THREE.Mesh(hotGeo, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }))
    const hotFrame = new THREE.LineSegments(
      new THREE.EdgesGeometry(hotGeo),
      new THREE.LineBasicMaterial({ color: new THREE.Color(IG_HEX).multiplyScalar(1.6), toneMapped: false })
    )
    hot.add(hotFace, hotFrame)
    hot.rotation.x = -(Math.PI / 2 - IG_LEAN)
    hot.visible = false
    const group = new THREE.Group()
    group.position.y = 0.06
    group.visible = false
    group.add(mesh, hot)
    // each lane is named where it starts
    for (const lane of lanes.values()) {
      const tag = makeLabel(`@${lane.first.account}${site(lane.first) === 'x' ? ' · x' : ''}`, { color: IG_HEX })
      tag.scale.setScalar(1.5)
      tag.rotation.x = -(Math.PI / 2 - IG_LEAN)
      tag.position.set(lane.first.x - tag.userData.w * 1.5 - 0.8, 0.02, lane.z)
      tag.position.y += 0.75 * Math.sin(IG_LEAN)
      tag.position.z -= 0.75 * Math.cos(IG_LEAN)
      tag.visible = false
      lane.tag = tag
      group.add(tag)
    }
    scene.add(group)
    const when = (d) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    // what the side window is handed for a post
    const peekOf = (p) => (p.peek ??= {
      id: `${site(p)}-${p.id}`,
      path: `~/${site(p)}/${p.account}`,
      media: p.media.map((m) => ({
        ...m,
        src: withBase(m.src),
        ...(m.poster && { poster: withBase(m.poster) }),
        alt: `@${p.account} · ${when(p.date)}`,
      })),
      entry: {
        id: `${site(p)}-${p.id}`,
        kind: site(p),
        label: when(p.date),
        title: `@${p.account}`,
        fullTitle: `@${p.account}`,
        description: p.caption || '',
        links: [{ label: site(p) === 'x' ? 'view on x.com' : 'view on instagram', url: p.url }],
        skills: [],
      },
    })
    let shown = 0
    let lit = null // the post the lit tile is showing
    let glow = 0
    return {
      list,
      mesh,
      peekOf,
      depth,
      get shown() { return shown },
      update(ease) {
        shown = 0
        while (shown < list.length && list[shown].at <= pos + 0.01) shown++
        geo.setDrawRange(0, shown * 6)
        group.visible = gramOn && shown > 0
        group.position.z = edge.front - depth + 3.2
        for (const lane of lanes.values()) lane.tag.visible = lane.first.at <= pos + 0.01
        if (hoverPost && (!group.visible || hoverPost.at > pos + 0.01)) setHoverPost(null) // not built (any more)
        if (hoverPost && hoverPost !== lit) {
          lit = hoverPost
          const [u0, u1, v0, v1] = uvOf(lit.tile)
          hotGeo.attributes.uv.array.set([u0, v1, u1, v1, u0, v0, u1, v0])
          hotGeo.attributes.uv.needsUpdate = true
          hot.position.set(lit.x + IG_T / 2, 0.02, lit.z + 0.05)
          glow = Math.min(glow, 0.35)
        }
        glow += ((hoverPost ? 1 : 0) - glow) * ease
        hot.visible = !!lit && glow > 0.02
        hot.scale.setScalar(1 + 1.2 * glow)
      },
    }
  })()
  function setHoverPost(p) {
    if (p === hoverPost) return
    hoverPost = p
    setPeek(p ? gram.peekOf(p) : null)
  }
  // a click keeps the post up in the side window (and gives its video sound)
  function pinPost(p) {
    hoverPost = p
    setPeek(gram.peekOf(p), { pin: true })
  }

  // --- back wall: running count of everything started so far ---
  const STEP_H = 0.5
  const chart = (() => {
    const steps = [...entries].sort((a, b) => a.x0 - b.x0)
    // per step: a riser at its start, then a run to the next start (4 vertices)
    const full = []
    for (let i = 0; i < steps.length; i++) {
      const y = (i + 1) * STEP_H
      const x1 = i + 1 < steps.length ? steps[i + 1].x0 : total
      full.push(steps[i].x0, i * STEP_H, BACK, steps[i].x0, y, BACK, steps[i].x0, y, BACK, x1, y, BACK)
    }
    const green = new THREE.Color('#33ff33').multiplyScalar(1.5)
    const line = segments(full, green)
    // the run the playhead is on is drawn live, up to the playhead
    const head = segments([0, 0, BACK, 0, 0, BACK], green)
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 12, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#c8ffc8').multiplyScalar(2), toneMapped: false })
    )
    // "<n> so far", riding the head of the line
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 64
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    const tag = new THREE.Mesh(
      new THREE.PlaneGeometry(7.2, 1.8),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
    )
    let shownN = -1
    const setCount = (n) => {
      if (n === shownN) return
      shownN = n
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, 256, 64)
      ctx.font = `700 40px ${MONO}`
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'right'
      ctx.fillStyle = '#c8ffc8'
      ctx.fillText(`${n} so far`, 252, 34)
      tex.needsUpdate = true
    }
    wall.add(line, head, dot, tag)
    return { steps, line, head, dot, tag, setCount }
  })()

  // --- playhead: the "when" you are at ---
  const playhead = new THREE.Group()
  let playLine, sheet
  {
    const c = new THREE.Color('#c8ffc8').multiplyScalar(1.7)
    // its line across the board and its post on the back wall follow the edges
    playLine = segments([0, 0.05, BACK, 0, 0.05, FRONT, 0, 0, BACK, 0, 15, BACK], c, 0.9)
    playhead.add(playLine)
    sheet = new THREE.Mesh(
      new THREE.PlaneGeometry(FRONT - BACK, 15),
      new THREE.MeshBasicMaterial({ color: 0x33ff33, transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })
    )
    sheet.rotation.y = Math.PI / 2
    sheet.position.set(0, 7.5, (FRONT + BACK) / 2)
    playhead.add(sheet)
    scene.add(playhead)
  }
  function fitPlayhead() {
    const p = playLine.geometry.attributes.position
    p.setZ(0, edge.back); p.setZ(1, edge.front); p.setZ(2, edge.back); p.setZ(3, edge.back)
    p.needsUpdate = true
    playLine.geometry.computeBoundingSphere()
    sheet.scale.x = (edge.front - edge.back) / (FRONT - BACK)
    sheet.position.z = (edge.front + edge.back) / 2
  }

  // --- globe: where home was. It rides with the camera in a corner of the
  // view and turns to keep the current place facing you; each move draws an
  // arc from the old home to the new one as the playhead comes up on its date.
  // An entry that happened somewhere else (a "place") leaves an arc out to it,
  // and the marker goes there while that entry is the one in focus.
  const placeEl = $('.tml-place')
  const globe = (() => {
    if (!places.length) return null
    const GLOBE_D = 12 // how far in front of the camera it hangs
    const ARC_N = 40
    const TRAVEL = 9 // world units of time a move takes to draw
    const at = (lat, lon, r = 1) => {
      const p = (lat * Math.PI) / 180
      const l = (lon * Math.PI) / 180
      return new THREE.Vector3(r * Math.cos(p) * Math.sin(l), r * Math.sin(p), r * Math.cos(p) * Math.cos(l))
    }
    const holder = new THREE.Group()
    const spin = new THREE.Group()
    spin.rotation.order = 'XYZ'
    // a dark body, so the far side's coastlines do not show through
    holder.add(new THREE.Mesh(new THREE.SphereGeometry(0.99, 48, 32), new THREE.MeshBasicMaterial({ color: 0x020d06, toneMapped: false })))
    const rim = []
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2
      const b = ((i + 1) / 96) * Math.PI * 2
      rim.push(Math.cos(a) * 1.03, Math.sin(a) * 1.03, 0, Math.cos(b) * 1.03, Math.sin(b) * 1.03, 0)
    }
    holder.add(segments(rim, new THREE.Color(0.1, 0.75, 0.2)), spin)
    const grid = []
    const push = (list, a, b) => list.push(a.x, a.y, a.z, b.x, b.y, b.z)
    for (let lon = -180; lon < 180; lon += 30) for (let lat = -88; lat < 88; lat += 4) push(grid, at(lat, lon), at(lat + 4, lon))
    for (let lat = -60; lat <= 60; lat += 30) for (let lon = -180; lon < 180; lon += 4) push(grid, at(lat, lon), at(lat, lon + 4))
    spin.add(segments(grid, new THREE.Color(0.02, 0.17, 0.05)))
    const coast = []
    for (const line of topoMesh(landTopo, landTopo.objects.land).coordinates) {
      for (let i = 0; i + 1 < line.length; i++) push(coast, at(line[i][1], line[i][0], 1.002), at(line[i + 1][1], line[i + 1][0], 1.002))
    }
    spin.add(segments(coast, new THREE.Color(0.16, 0.95, 0.28)))

    const amber = new THREE.Color('#ffb000')
    const stops = places.map((p) => ({ ...p, x: X(p.t), v: at(p.lat, p.lon) }))
    const dotGeo = new THREE.SphereGeometry(0.02, 10, 8)
    // an arc lifted off the surface, higher the farther it goes
    const arcBetween = (from, to) => {
      const angle = from.angleTo(to)
      const lift = 0.015 + angle * 0.22
      const arc = []
      for (let k = 0; k <= ARC_N; k++) {
        const u = k / ARC_N
        const w = angle > 1e-4 ? Math.sin(u * angle) / Math.sin(angle) : u
        const w0 = angle > 1e-4 ? Math.sin((1 - u) * angle) / Math.sin(angle) : 1 - u
        arc.push(from.clone().multiplyScalar(w0).addScaledVector(to, w).normalize().multiplyScalar(1.004 + lift * Math.sin(Math.PI * u)))
      }
      return arc
    }
    const arcLine = (arc, color) => {
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(arc),
        new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(1.5), toneMapped: false })
      )
      spin.add(line)
      return line
    }
    const along = (arc, u, out) => {
      const f = clamp(u, 0, 1) * ARC_N
      const k = Math.min(ARC_N - 1, Math.floor(f))
      return out.copy(arc[k]).lerp(arc[k + 1], f - k)
    }
    stops.forEach((s, i) => {
      s.dot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: amber.clone().multiplyScalar(1.2), toneMapped: false }))
      s.dot.position.copy(s.v).multiplyScalar(1.004)
      spin.add(s.dot)
      if (!i) return
      s.span = Math.min(TRAVEL, (s.x - stops[i - 1].x) * 0.6)
      s.arc = arcBetween(stops[i - 1].v, s.v)
      s.line = arcLine(s.arc, amber)
    })
    // trips: out from wherever home was then
    const trips = entries.filter((e) => e.place).map((e) => {
      const home = stops.filter((s) => s.x <= e.x0 + 0.01).pop() || stops[0]
      const v = at(e.place.lat, e.place.lon)
      const arc = arcBetween(home.v, v)
      const color = new THREE.Color(KIND[e.kind].hex)
      const dot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(1.2), toneMapped: false }))
      dot.position.copy(v).multiplyScalar(1.004)
      spin.add(dot)
      return { entry: e, arc, line: arcLine(arc, color), dot, there: 0, drawn: 0 }
    })
    // you are here
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 14, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.5, 1.2), toneMapped: false })
    )
    const ping = segments(rim, amber.clone().multiplyScalar(1.4))
    ping.material.transparent = true
    marker.add(ping)
    spin.add(marker)
    camera.add(holder)
    scene.add(camera)

    const here = new THREE.Vector3()
    const FACING = new THREE.Vector3(0, 0, 1)
    const toEye = new THREE.Vector3()
    let named = null
    return {
      // sized and placed against the view's top-right, clear of the panel below it
      place(w, h, narrow) {
        const hh = Math.tan((camera.fov * Math.PI) / 360) * GLOBE_D
        const hw = hh * camera.aspect
        // wide: top right, above the axis · narrow: over the board, between tray and panel
        const r = narrow ? hw * 0.3 : hh * 0.25
        holder.position.set(hw - r * 1.3, narrow ? hh * 0.1 : hh * 0.58, -GLOBE_D)
        holder.scale.setScalar(r)
        // off to the side it would be seen at an angle: turn its face to the eye
        holder.quaternion.setFromUnitVectors(FACING, toEye.copy(holder.position).negate().normalize())
        placeEl.style.left = `${((holder.position.x / hw + 1) / 2) * w}px`
        placeEl.style.top = `${((1 - (holder.position.y - r * 1.08) / hh) / 2) * h}px`
      },
      update(now, f, ease) {
        here.copy(stops[0].v)
        let name = stops[0].name
        for (const s of stops) {
          s.dot.visible = pos >= s.x - 0.01
          if (!s.line) continue
          const u = clamp((pos - (s.x - s.span)) / s.span, 0, 1)
          s.line.visible = u > 0
          s.line.geometry.setDrawRange(0, Math.floor(u * ARC_N) + 1)
          if (u <= 0) continue
          along(s.arc, u, here)
          name = u < 1 ? `→ ${s.name}` : s.name
        }
        for (const t of trips) {
          // the arc out draws once the trip has happened, and stays; the marker
          // rides it out while the trip is in focus and comes home after
          const past = pos >= t.entry.x0 - 0.01
          t.drawn += ((past ? 1 : 0) - t.drawn) * ease * 0.5
          t.there += ((past && f === t.entry ? 1 : 0) - t.there) * ease * 0.5
          t.line.visible = t.dot.visible = t.drawn > 0.02
          t.line.geometry.setDrawRange(0, Math.floor(t.drawn * ARC_N) + 1)
          t.dot.scale.setScalar(t.drawn > 0.97 ? 1 : 0.001)
          if (t.there > 0.01) {
            along(t.arc, t.there, here)
            if (t.there > 0.5) name = t.entry.place.name
          }
        }
        marker.position.copy(here)
        // north stays up: turn the place to face the camera, a little below centre
        const n = here.clone().normalize()
        spin.rotation.set(Math.asin(n.y) - 0.22, -Math.atan2(n.x, n.z), 0)
        const beat = (now / 1400) % 1
        ping.scale.setScalar(0.04 + 0.1 * beat)
        ping.material.opacity = reduceMotion ? 0.6 : 1 - beat
        ping.quaternion.copy(spin.quaternion).invert() // the ring faces you, not the pole
        if (name !== named) {
          named = name
          placeEl.textContent = name
          placeEl.hidden = false
        }
      },
    }
  })()

  // --- responsive rig: wide screens see ~5 years at once, narrow ones ~2 ---
  const rig = { zoom: 1 }
  let zoom = 1 // how far the camera has pulled back (see ZOOM_OUT)
  let lead = 0.8 // where the playhead sits across the view (eases to rig.lead or the background's)
  function resize() {
    const w = root.clientWidth || window.innerWidth
    const h = root.clientHeight || window.innerHeight
    const aspect = w / h
    const narrow = aspect < 0.95
    Object.assign(rig, narrow
      ? { narrow, fov: 50, camY: 60, camZ: 70, lookZ: 14, lead: 0 }
      : { narrow, fov: 36, camY: 64, camZ: 82, lookZ: 9, lead: 0.2 })
    const dist = Math.hypot(rig.camY, rig.camZ - rig.lookZ)
    rig.halfW = Math.tan((rig.fov * Math.PI) / 360) * dist * aspect
    rig.pxToWorld = (rig.halfW * 2) / w
    camera.fov = rig.fov
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    // as the background, mostly under the terminal: 1x is plenty, and cheap
    const dpr = api.full ? Math.min(window.devicePixelRatio || 1, 2) : 1
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    composer.setPixelRatio(dpr)
    composer.setSize(w, h)
    globe?.place(w, h, narrow)
    skyline.resize(rig.fov, aspect)
  }

  // --- filters (legend chips double as toggles) ---
  const enabled = new Set(Object.keys(KIND))
  let stops = entries
  const filtersEl = $('.tml-filters')
  for (const [key, kind] of Object.entries(KIND)) {
    const n = entries.filter((e) => e.kind === key).length
    if (!n) continue
    const b = document.createElement('button')
    b.type = 'button'
    b.className = `tml-chip tml-${key}`
    b.setAttribute('aria-pressed', 'true')
    b.textContent = `${kind.plural} ${n}`
    b.addEventListener('click', () => {
      if (enabled.has(key) && enabled.size === 1) return // keep at least one
      enabled.has(key) ? enabled.delete(key) : enabled.add(key)
      b.setAttribute('aria-pressed', String(enabled.has(key)))
      stops = entries.filter((e) => enabled.has(e.kind))
      for (const e of entries) e.dot.hidden = !enabled.has(e.kind)
      focused = undefined // re-evaluate the panel
    })
    filtersEl.append(b)
  }
  if (gram) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'tml-chip tml-instagram'
    b.setAttribute('aria-pressed', 'true')
    b.textContent = `social ${gram.list.length}`
    b.addEventListener('click', () => {
      gramOn = !gramOn
      b.setAttribute('aria-pressed', String(gramOn))
    })
    filtersEl.append(b)
  }

  // --- scrubber ---
  const track = $('.tml-scrub-track')
  const pct = (d) => `${(clamp(d / total, 0, 1) * 100).toFixed(3)}%`
  for (let y = L.first; y <= lastYear; y++) {
    const t = document.createElement('span')
    t.className = 'tml-tick tml-tick-busy'
    t.style.left = pct(X(y))
    t.dataset.year = `’${String(y).slice(2)}`
    track.append(t)
  }
  for (const e of entries) {
    e.dot = document.createElement('span')
    e.dot.className = `tml-dot tml-${e.kind}`
    e.dot.style.left = pct(e.d)
    track.append(e.dot)
  }

  // --- motion state ---
  const MIN = -4
  const MAX = total
  let pos = MIN // the playhead, in world x
  let target = MIN
  let focused // entry | null (undefined forces a panel refresh)
  let lastInput = 0
  let playing = false
  let playT = 0
  let raf = 0
  let lastT = 0
  let shown = ''
  const api = { open: false, full: false }

  const nearest = (d) => {
    let best = null
    for (const e of stops) if (!best || Math.abs(e.d - d) < Math.abs(best.d - d)) best = e
    return best
  }
  function goTo(d, { user = true } = {}) {
    target = clamp(d, MIN, MAX)
    lastInput = performance.now()
    if (user) setPlaying(false)
  }
  function step(dir, opts) {
    // from wherever we are heading, to the next stop in that direction
    const here = target
    const list = dir > 0 ? stops : [...stops].reverse()
    const next = list.find((e) => (dir > 0 ? e.d > here + 0.2 : e.d < here - 0.2))
    if (next) goTo(next.d, opts)
    else goTo(dir > 0 ? MAX : MIN, opts)
    return !!next
  }
  // where the story is told from (the list opens there too)
  const storyD = () => entries.find((e) => e.id === STORY_START)?.d ?? stops[0]?.d ?? MIN
  function setPlaying(on) {
    playing = on
    playT = 0
    playBtn.textContent = on ? '[❚❚ pause]' : '[▶ play]'
    playBtn.setAttribute('aria-pressed', String(on))
  }

  // --- info panel ---
  const make = (tag, cls, text) => {
    const n = document.createElement(tag)
    if (cls) n.className = cls
    if (text != null) n.textContent = text
    return n
  }
  function showPanel(e) {
    if (!e) { panel.hidden = true; return }
    const kind = KIND[e.kind]
    panel.hidden = false
    panel.className = `tml-panel tml-${e.kind}`
    panel.replaceChildren()
    // title strip: what it is, when, and where you are in the story
    const head = make('header', 'tml-panel-head')
    head.append(
      make('span', 'tml-panel-kind', kind.label),
      make('span', 'tml-panel-date', e.label),
      make('span', 'tml-panel-count', `${stops.indexOf(e) + 1}/${stops.length}`)
    )
    // the picture is a backdrop that dissolves into the panel; the title sits on its foot
    const hero = make('div', 'tml-panel-hero')
    if (e.image) {
      hero.classList.add('tml-has-img')
      const img = document.createElement('img')
      img.src = withBase(e.image.src)
      img.alt = e.image.alt || ''
      img.decoding = 'async'
      hero.append(img)
    }
    hero.append(make('h2', '', e.fullTitle))
    // its number in the story, as a watermark behind the text
    const ghost = make('div', 'tml-panel-ghost', String(stops.indexOf(e) + 1).padStart(2, '0'))
    ghost.setAttribute('aria-hidden', 'true')
    panel.append(head, hero, ghost)
    const body = make('div', 'tml-panel-body')
    const desc = make('div', 'tml-panel-desc')
    for (const para of e.description.split('\n\n')) desc.append(make('p', '', para))
    body.append(desc)
    if (e.video) {
      const video = document.createElement('video')
      video.className = 'tml-panel-video'
      video.src = withBase(e.video.src) + (e.video.start ? `#t=${e.video.start}` : '')
      if (e.video.poster) video.poster = withBase(e.video.poster)
      video.controls = true
      video.preload = 'none'
      video.playsInline = true
      if (e.video.title) video.setAttribute('aria-label', e.video.title)
      body.append(video)
    }
    if (e.spotify) {
      // a Spotify player for the music it made
      const frame = document.createElement('iframe')
      frame.className = 'tml-panel-spotify'
      frame.src = e.spotify.src
      frame.title = e.spotify.title || 'Spotify player'
      frame.loading = 'lazy'
      frame.allow = 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture'
      body.append(frame)
    }
    if (e.parent) {
      // a moment within a role: say whose, and offer the way back to it
      const up = make('button', 'tml-panel-within', `↳ during ${e.parent.short || e.parent.title}`)
      up.type = 'button'
      up.addEventListener('click', () => goTo(e.parent.d))
      body.append(up)
    }
    const kids = e.kids.filter((c) => enabled.has(c.kind))
    if (kids.length) {
      // a role's moments, each with its picture: click to go to it
      const list = make('ul', 'tml-panel-moments')
      for (const c of kids) {
        const b = make('button')
        b.type = 'button'
        if (c.image) {
          const img = document.createElement('img')
          img.src = withBase(c.image.src)
          img.alt = ''
          img.loading = 'lazy'
          img.decoding = 'async'
          b.append(img)
        } else b.append(make('span', 'tml-panel-moment-mark', '◇'))
        const text = make('span', 'tml-panel-moment-text')
        text.append(make('span', 'tml-panel-moment-when', c.label), make('span', '', c.short || c.title))
        b.append(text)
        b.addEventListener('click', () => goTo(c.d))
        const li = make('li')
        li.append(b)
        list.append(li)
      }
      body.append(make('div', 'tml-panel-sub', kids.length === 1 ? 'moment' : 'moments'), list)
    }
    if (e.badge) {
      // the badge it earned; a peak adds where it stands
      const chips = make('ul', 'tml-panel-skills tml-panel-badge')
      const li = make('li')
      const icon = document.createElement('canvas')
      icon.width = icon.height = 32
      const ctx = icon.getContext('2d')
      ctx.fillStyle = ctx.strokeStyle = kind.hex
      drawSkillIcon(ctx, e.badge.icon, 16, 16, 26)
      li.append(icon, make('span', '', [e.badge.name, e.badge.note].filter(Boolean).join(' · ')))
      chips.append(li)
      if (e.peak) chips.append(make('li', '', e.peak.range))
      if (e.place) chips.append(make('li', '', e.place.name))
      body.append(chips)
    }
    if (e.skills.length) {
      // the same icons as the badges on the board and in the tray
      const chips = make('ul', 'tml-panel-skills')
      for (const name of e.skills) {
        const li = make('li')
        const icon = document.createElement('canvas')
        icon.width = icon.height = 32
        const ctx = icon.getContext('2d')
        ctx.fillStyle = ctx.strokeStyle = skillColor(name) || '#6fe9ff'
        drawSkillIcon(ctx, name, 16, 16, 26)
        li.append(icon, make('span', '', name))
        chips.append(li)
      }
      body.append(chips)
    }
    const foot = make('footer', 'tml-panel-foot')
    const links = make('div', 'tml-panel-links')
    if (e.slug) {
      const a = make('a', 'tml-panel-primary', 'open project →')
      a.href = withBase(`/projects/${e.slug}`)
      links.append(a)
    }
    for (const l of e.links) {
      const a = make('a', '', `${l.label} ↗`)
      a.href = l.url.startsWith('/') ? withBase(l.url) : l.url // a file on this site (a paper) keeps the base path
      a.rel = 'noopener'
      a.target = '_blank'
      links.append(a)
    }
    const nav = make('div', 'tml-panel-nav')
    const at = stops.indexOf(e)
    for (const [dir, text, label] of [[-1, '‹', 'previous entry'], [1, '›', 'next entry']]) {
      const b = make('button', '', text)
      b.type = 'button'
      b.setAttribute('aria-label', label)
      b.disabled = dir < 0 ? at <= 0 : at >= stops.length - 1
      b.addEventListener('click', () => step(dir))
      nav.append(b)
    }
    foot.append(links, nav)
    panel.append(body, foot)
    if (!reduceMotion) {
      panel.animate({ opacity: [0, 1], transform: ['translateY(10px)', 'none'] }, { duration: 220, easing: 'ease-out' })
    }
  }

  // --- proficiencies: a badge per skill, laid on the board's front lane where
  // it was first picked up. Badges pop in as the playhead reaches them, so the
  // lane fills left → right; a badge is lit while its skill is in use. The
  // board scrolls away, so each badge earned is also collected in the HUD tray
  // under the readout: that is the whole skillset so far, at any point in time.
  // An entry with a badge of its own (a peak climbed, a trek, a voyage) earns it
  // the same way: a round one, in its kind's colour, on the day — and it stays
  // lit, since it is not something you stop having.
  const badges = []
  let hoverType = null // the type of the tray badge under the pointer
  const tray = $('.tml-tray')
  // hexagonal medallion with the skill's icon, in the skill's colour
  function medallion(ctx, s, hx, hy, R, line) {
    // logos keep their brand colour; generic icons take the board's cyan
    ctx.fillStyle = ctx.strokeStyle = s.badge ? KIND[s.entry.kind].hex : skillColor(s.name) || '#6fe9ff'
    ctx.beginPath()
    if (s.badge) ctx.arc(hx, hy, R * 0.94, 0, Math.PI * 2)
    else {
      for (let k = 0; k < 6; k++) {
        const a = (Math.PI / 3) * k - Math.PI / 2
        ctx.lineTo(hx + R * Math.cos(a), hy + R * Math.sin(a))
      }
    }
    ctx.closePath()
    ctx.globalAlpha = 0.12
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.lineWidth = line
    ctx.stroke()
    drawSkillIcon(ctx, s.badge ? s.badge.icon : s.name, hx, hy, R)
  }
  {
    const skills = new Map()
    for (const e of entries) {
      for (const name of e.skills) {
        if (!skills.has(name)) skills.set(name, { name, spans: [], entry: e }) // entry: where it was first used
        skills.get(name).spans.push([e.x0, Math.max(e.x1, e.x0)])
      }
      if (e.badge) skills.set(`badge:${e.id}`, { name: e.badge.name, badge: e.badge, spans: [[e.x0, Infinity]], entry: e })
    }
    // a badge is a hexagonal medallion with the skill's icon, its name beneath
    const CW = 6.4 // world units
    const CH = 6.2
    const PW = 256 // canvas px
    const PH = Math.round((PW * CH) / CW)
    const PITCH = CH + 0.2
    const projRows = Math.max(0, ...entries.filter((e) => e.front).map((e) => e.row + 1))
    const z0 = LANE0 + (projRows - 1) * ROW + BAR_D + 1.2
    const nRows = Math.max(2, Math.floor((FRONT - z0) / PITCH))
    const rowEnd = new Array(nRows).fill(-Infinity)
    const list = [...skills.values()]
    for (const s of list) {
      s.spans.sort((a, b) => a[0] - b[0])
      s.first = s.spans[0][0]
    }
    list.sort((a, b) => a.first - b.first)
    const geo = new THREE.PlaneGeometry(CW, CH)
    for (const s of list) {
      // first free row at its start; if the lane is full there, the row that frees up soonest
      let row = rowEnd.findIndex((end) => end <= s.first + 0.3)
      if (row === -1) row = rowEnd.indexOf(Math.min(...rowEnd))
      const x = Math.max(s.first + 0.3, rowEnd[row])
      rowEnd[row] = x + CW + 0.3
      const canvas = document.createElement('canvas')
      canvas.width = PW
      canvas.height = PH
      const ctx = canvas.getContext('2d')
      const hx = PW / 2
      medallion(ctx, s, hx, 92, 84, 5)
      // name: one line, or two split at the most even word break
      const words = s.name.split(' ')
      let lines = [s.name]
      let px = 30
      ctx.font = `700 ${px}px ${MONO}`
      if (s.badge?.note) lines = [s.name, s.badge.note] // a peak is named with its height
      else if (ctx.measureText(s.name).width > PW - 8 && words.length > 1) {
        let best = null
        for (let k = 1; k < words.length; k++) {
          const pair = [words.slice(0, k).join(' '), words.slice(k).join(' ')]
          const wide = Math.max(...pair.map((l) => ctx.measureText(l).width))
          if (!best || wide < best.wide) best = { pair, wide }
        }
        lines = best.pair
      }
      const wide = Math.max(...lines.map((l) => ctx.measureText(l).width))
      if (wide > PW - 8) px = Math.floor((px * (PW - 8)) / wide)
      ctx.font = `700 ${px}px ${MONO}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#dff6ff'
      lines.forEach((l, k) => ctx.fillText(l, hx, (lines.length === 1 ? 206 : 198) + k * 32))
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false })
      )
      mesh.rotation.x = -Math.PI / 2
      mesh.position.set(x + CW / 2, 0.06, z0 + row * PITCH + CH / 2)
      mesh.visible = false
      scene.add(mesh)
      // the same medallion, small, for the tray: hover names it, click goes
      // back to where it was first used
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.className = 'tml-tray-chip'
      chip.tabIndex = -1 // 60-odd tab stops would bury the scrubber; pointer only
      chip.hidden = true
      const tip = s.badge
        ? [s.name, s.badge.note, s.entry.label].filter(Boolean).join(' · ')
        : `${s.name} · ${Math.floor(s.entry.start)}`
      chip.setAttribute('aria-label', tip)
      const face = document.createElement('canvas')
      face.width = face.height = 72
      medallion(face.getContext('2d'), s, 36, 36, 33, 3)
      chip.append(face)
      // badges of a type (every summit, every ski trip) share an icon; hovering
      // one lights them all, in the tray and on the board
      const type = s.badge ? `badge:${s.badge.icon}` : `skill:${s.name}`
      chip.addEventListener('pointerenter', () => { showTip(chip, tip); hoverType = type })
      chip.addEventListener('pointerleave', () => { hideTip(); if (hoverType === type) hoverType = null })
      chip.addEventListener('click', () => goTo(s.entry.d))
      badges.push({ ...s, type, mesh, chip, at: Math.min(x, total - 0.5), pop: 0, glow: 0, have: false, state: '' })
    }
    // tray order = the order they are earned, so the tray only ever grows at its end
    badges.sort((a, b) => a.at - b.at)
    tray.append(...badges.map((b) => b.chip))
  }
  const tipEl = $('.tml-tip')
  function showTip(chip, text) {
    tipEl.textContent = text
    tipEl.hidden = false
    const r = chip.getBoundingClientRect()
    tipEl.style.left = `${clamp(r.left, 8, root.clientWidth - tipEl.offsetWidth - 8)}px`
    tipEl.style.top = `${r.top - tipEl.offsetHeight - 8}px` // above: the rows below stay readable
  }
  function hideTip() { tipEl.hidden = true }
  let earned = 0 // proficiencies only; the round badges are counted with their kind
  const nSkills = badges.filter((b) => !b.badge).length
  const flyFrom = new THREE.Vector3()
  function collect(fresh) {
    if (reduceMotion) return
    // one or two at a time fly from their place on the board up to the tray;
    // a jump through time that earns a pile at once just pops them in
    const fly = fresh.length <= 3
    if (fly) camera.updateMatrixWorld()
    for (const b of fresh) {
      let from = 'scale(0.2)'
      if (fly) {
        flyFrom.copy(b.mesh.position).project(camera)
        if (Math.abs(flyFrom.x) < 1.1 && Math.abs(flyFrom.y) < 1.1) {
          const r = b.chip.getBoundingClientRect()
          const dx = ((flyFrom.x + 1) / 2) * root.clientWidth - (r.left + r.width / 2)
          const dy = ((1 - flyFrom.y) / 2) * root.clientHeight - (r.top + r.height / 2)
          from = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(3)`
        }
      }
      b.chip.animate({ transform: [from, 'none'] }, { duration: fly ? 850 : 260, easing: 'cubic-bezier(0.3, 0, 0.2, 1)' })
    }
  }
  function updateBadges(f, ease) {
    earned = 0
    const fresh = []
    for (const b of badges) {
      const have = pos >= b.at - 0.01
      if (have && !b.badge) earned++
      if (have !== b.have) {
        b.have = have
        b.chip.hidden = !have
        if (!have && b.chip.matches(':hover')) hideTip()
        if (have) fresh.push(b)
      }
      b.pop += ((have ? 1 : 0) - b.pop) * ease
      b.mesh.visible = b.pop > 0.01
      if (!b.mesh.visible) continue
      const inUse = b.spans.some(([a, z]) => pos >= a - 0.01 && pos <= z + 0.01)
      const hot = (b.type === hoverType || (b.badge ? f === b.entry : f?.skills.includes(b.name))) ? 1 : 0
      b.glow += ((hot ? 1 : inUse ? 0.45 : 0) - b.glow) * ease
      const state = !have ? '' : hot ? 'hot' : inUse ? 'on' : ''
      if (state !== b.state) b.chip.dataset.state = b.state = state
      b.mesh.scale.setScalar(b.pop * (1 + 0.12 * (hot ? b.glow : 0)))
      // colour lives in the texture; the material only sets how lit the badge is
      b.mesh.material.color.setScalar(0.7 + 0.6 * b.glow)
      b.mesh.material.opacity = b.pop
    }
    if (fresh.length) collect(fresh)
  }

  // --- readout: year, the title held at that moment, running totals ---
  function readout(f) {
    const t = L.first + Math.max(0, pos) / YEAR_W
    const yearN = Math.min(lastYear, Math.floor(t))
    const year = pos >= total - 0.05 ? 'NOW' : String(yearN)
    const started = entries.filter((e) => e.x0 <= pos + 0.01)
    // the role in force: the one in focus if it is a role, else the latest still running
    const running = started.filter((e) => e.kind === 'role' && pos <= e.x1 + 0.01)
    const own = f?.parent || f
    const role = own?.kind === 'role' ? own : running[running.length - 1]
    // a moment within the role may change the title held from then on
    let job = role?.job
    for (const c of role?.kids || []) if (c.job && c.x0 <= pos + 0.01) job = c.job
    const now = role ? `${job} @ ${role.company}` : ''
    const count = (k) => started.filter((e) => e.kind === k).length
    const years = Math.floor(Math.max(0, pos) / YEAR_W)
    const some = (k) => {
      const c = count(k)
      return `${c} ${c === 1 ? KIND[k].label : KIND[k].plural}`
    }
    const stats = [
      `${years} ${years === 1 ? 'yr' : 'yrs'} in`,
      count('role') ? some('role') : '',
      count('project') ? some('project') : '',
      count('consulting') ? some('consulting') : '',
      count('education') ? some('education') : '',
      count('moment') ? some('moment') : '',
      count('summit') ? some('summit') : '',
      count('life') ? `${count('life')} life` : '',
      earned ? `${earned}/${nSkills} proficiencies` : '',
    ].filter(Boolean).join(' · ')
    const key = `${year}|${now}|${stats}`
    if (key === shown) return
    shown = key
    yearEl.textContent = year
    nowEl.textContent = now ? `▸ ${now}` : ''
    statsEl.textContent = stats
    scrub.setAttribute('aria-valuenow', String(yearN))
    scrub.setAttribute('aria-valuetext', f ? `${year}: ${f.fullTitle}` : year)
  }

  // --- the board's extent: everything built so far, with room around it ---
  const goal = { ...EDGE_MIN }
  function fitBoard(dt, f) {
    goal.back = EDGE_MIN.back
    goal.front = EDGE_MIN.front
    goal.right = EDGE_MIN.right
    for (const e of entries) {
      if (e.x0 > pos + 0.01) continue
      const deep = e.mountain ? PEAK_R : BAR_D / 2
      if (e.z < 0) goal.back = Math.min(goal.back, e.z - deep - 2)
      else goal.front = Math.max(goal.front, e.z + deep + 2)
      const end = e.point && !e.carded ? e.x1 + TAG_GAP + e.tagW : Math.min(e.x1, pos)
      goal.right = Math.max(goal.right, end)
    }
    for (const b of badges) if (b.have) goal.front = Math.max(goal.front, b.mesh.position.z + 4)
    if (gram?.shown && gramOn) goal.front += gram.depth // the contact sheet lies beyond all of it
    // (and the whole of the block in focus: its outline shows where it ends)
    goal.right = Math.min(X_MAX, Math.max(goal.right, pos, f && !f.present ? f.x1 : -Infinity) + YEAR_W * 1.5)
    const k = 1 - Math.exp(-dt * (reduceMotion ? 30 : 2.5))
    for (const side of ['back', 'front', 'right']) {
      edge[side] += (goal[side] - edge[side]) * k
      if (Math.abs(goal[side] - edge[side]) < 0.005) edge[side] = goal[side]
    }
    board.draw(edge)
    wall.position.z = edge.back - BACK
    fitPlayhead()
    for (const m of nowMarks) m.visible = edge.right >= total
  }

  // --- frame ---
  const pointer = { x: 0, y: 0 }
  const tagLight = new THREE.Color(0.8, 1, 0.8)
  const tagDark = new THREE.Color(0.01, 0.03, 0.01)
  function frame(now) {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0)
    lastT = now
    const ease = Math.min(1, dt * 7)

    if (playing) {
      // hold each entry long enough to read it, and wait while the panel is being read
      // (as the background there is no panel to read: it just keeps building, and loops)
      // as the background the side window shows each stop: long enough to glance at
      const dwell = !api.full ? (focused ? clamp(4 + focused.description.length / 80, 5, 9) : 2.4) : focused ? clamp(3.5 + focused.description.length / 28, 5, 16) : 2
      if (!panel.matches(':hover') && !hoverPost) playT += dt // (nor while a post is being looked at)
      if (playT > dwell) {
        playT = 0
        if (!step(1, { user: false })) {
          if (api.full) setPlaying(false)
          else goTo(storyD(), { user: false })
        }
      }
    } else if (now - lastInput > 420) {
      // settle onto the nearest entry once the scrolling stops
      const n = nearest(target)
      if (n && Math.abs(n.d - target) < 1.3) target += (n.d - target) * Math.min(1, dt * 6)
    }
    pos += (target - pos) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 5)))

    // the camera pulls back as the board fills: the more entries the playhead
    // has reached, the farther out it sits (eased, so a jump glides there)
    let reached = 0
    for (const e of entries) if (e.x0 <= pos) reached++
    const fill = reached / entries.length
    const zoomGoal = 1 + ZOOM_OUT * fill * fill * (3 - 2 * fill)
    zoom += (zoomGoal - zoom) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 1.6)))
    // …and as the board grows deeper than it was laid out for, it pulls back
    // further and aims at the board's middle, so both edges stay in view
    const deep = 1 + 0.6 * Math.max(0, (edge.front - edge.back) / (FRONT - BACK) - 1)
    const lookZ = rig.lookZ + ((edge.front + edge.back) / 2 - (FRONT + BACK) / 2) * 0.5
    const view = zoom * deep
    const halfW = rig.halfW * view
    rig.zoom = view

    // the playhead sits right of centre on wide screens: the past fills the view.
    // As the background it sits near the right edge, so the built board shows
    // around the terminal and the newest block builds in the margin.
    const leadGoal = api.full || rig.narrow ? rig.lead : 0.8
    lead += (leadGoal - lead) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 3)))
    const cx = pos - lead * halfW
    const sway = reduceMotion ? 0 : 1
    camera.position.set(
      cx + pointer.x * 5 * sway,
      rig.camY * view + pointer.y * 2.5 * sway,
      lookZ + (rig.camZ - rig.lookZ) * view
    )
    camera.lookAt(cx, 0, lookZ)
    const viewLeft = cx - halfW * 0.86
    playhead.position.x = pos

    // the entry in focus is the last one reached, and it stays in focus (panel
    // and all) until the playhead gets to the next: time to read while moving on
    let f = null
    for (const e of stops) {
      if (e.d > pos + 1.2) break
      f = e
    }
    if (f !== focused) {
      focused = f
      showPanel(f)
      for (const e of entries) e.dot.classList.toggle('tml-dot-on', e === f)
    }
    // playing by itself behind the terminal: say where it is, once it gets there
    // (not on every entry it passes on the way)
    if (!api.full && !held && Math.abs(target - pos) < 1.5 && (focused?.id || null) !== told) {
      told = focused?.id || null
      setFocus(told, 'timeline')
    }

    for (const e of entries) {
      const on = enabled.has(e.kind)
      const dimK = on ? 1 : 0.1
      e.focus += ((e === f ? 1 : 0) - e.focus) * ease
      const k = e.focus
      if (e.group) {
        // the picture pops up off the block when the playhead gets there, and
        // comes forward while it is the one in focus
        e.up += ((pos >= e.x0 - 0.01 ? 1 : 0) - e.up) * ease
        const s = e.up
        e.group.visible = s > 0.01
        e.group.position.y = BAR_H * (1 + 0.8 * k)
        e.group.scale.setScalar(Math.max(s, 0.01))
        e.card.scale.setScalar(1 + 1.3 * k)
        e.card.position.z = 0.4 * k
        e.cardMat.color.setScalar((0.45 + 0.27 * k) * dimK)
        e.cardMat.opacity = s
        e.lineMat.color.copy(e.base).multiplyScalar((0.75 + 0.35 * k) * dimK)
        e.lineMat.opacity = s
      }
      if (e.mountain) {
        // rises when the playhead gets there; in focus it stands taller, its
        // snow brightens into the bloom and the beacon on top pulses
        e.risen += ((pos >= e.x0 - 0.01 ? 1 : 0) - e.risen) * ease
        e.mountain.visible = e.risen > 0.01
        e.mountain.scale.set(1 + 0.12 * k, Math.max(e.risen, 0.01) * (1 + 0.22 * k), 1 + 0.12 * k)
        e.rockMat.color.setScalar((0.6 + 0.45 * k) * dimK)
        e.ridgeMat.color.copy(e.base).multiplyScalar((0.22 + 0.75 * k) * dimK)
        e.ridgeMat.opacity = e.risen
        e.beaconMat.opacity = k * e.risen * (0.65 + 0.35 * Math.sin(now / 260)) * dimK
        e.plate.visible = k * e.risen > 0.03
        e.plate.material.opacity = k * e.risen * dimK
      }
      if (e.tether) {
        e.tether.visible = pos >= e.x0 - 0.01
        e.tether.material.opacity = (0.35 + 0.65 * k) * dimK
      }
      // a role lights up while one of its moments is the one in focus
      const kidK = f?.parent === e ? f.focus : 0
      const built = clamp(pos - e.x0, 0, e.len)
      const running = pos >= e.x0 && pos < e.x1 - 0.01
      e.live += ((running ? 1 : 0) - e.live) * ease
      e.mesh.visible = built > 0.02
      // (under a mountain the block is only its footing)
      e.mesh.scale.set(Math.max(built, 0.02), e.mountain ? 0.1 : BAR_H * (1 + 0.8 * k), BAR_D)
      // done = settled and dim · running = lit · focused = brightest
      const lum = (0.13 + 0.16 * e.live + 0.45 * k + 0.2 * kidK) * dimK
      e.mTop.color.copy(e.base).multiplyScalar(lum * 1.5)
      e.mFront.color.copy(e.base).multiplyScalar(lum * 0.85)
      e.mSide.color.copy(e.base).multiplyScalar(lum * 0.55)
      e.edgeMat.color.copy(e.base).multiplyScalar(0.7 + 0.5 * e.live + 0.9 * k)
      e.edgeMat.opacity = dimK
      if (e.point) {
        // the caption writes itself out beside the sliver once it is up, level
        // with its top face so the rows in front cannot hide it
        e.shown += ((pos >= e.x0 + 0.5 ? 1 : 0) - e.shown) * ease
        const reveal = e.shown
        e.tag.visible = !e.carded && !e.mountain && reveal > 0.02
        e.tag.scale.x = reveal
        e.tag.position.y = BAR_H * (1 + 0.8 * k) + 0.04
        e.tag.material.map.repeat.x = reveal
        e.tag.material.color.copy(e.base).lerp(tagLight, 0.55)
        e.tag.material.opacity = (0.7 + 0.3 * Math.max(k, e.live)) * dimK
        continue
      }
      // the label rides the front face; on long blocks it sticks to the left
      // edge of the view instead of scrolling away with the block's start
      const lw = e.tag.userData.w
      const lx = clamp(viewLeft, e.x0 + 0.6, Math.max(e.x0 + 0.6, e.x0 + e.len - lw - 0.6))
      const reveal = clamp((e.x0 + built - 0.3 - lx) / lw, 0, 1)
      e.tag.visible = reveal > 0.02
      e.tag.position.x = lx
      e.tag.scale.x = reveal
      e.tag.position.y = BAR_H * (1 + 0.8 * k) + 0.04
      e.tag.material.map.repeat.x = reveal
      e.tag.material.color.lerpColors(tagLight, tagDark, k)
      e.tag.material.opacity = (0.7 + 0.3 * Math.max(k, e.live)) * dimK
    }
    updateBadges(f, ease)
    if (f && !f.mountain) {
      ghost.visible = true
      ghost.position.copy(f.mesh.position)
      ghost.scale.set(f.len, BAR_H * (1 + 0.8 * f.focus), BAR_D)
      ghost.material.color.copy(f.base)
    } else ghost.visible = false

    // year numerals: lit once reached
    for (const y of yearMarks) {
      y.mesh.visible = y.x < edge.right - 1
      const lit = pos >= y.x - 0.01 ? 1 : 0
      if (lit !== y.lit) { y.lit = lit; y.mat.color.setScalar(lit ? 1.35 : 0.3) }
    }

    // back wall: draw the count only up to the playhead
    {
      const { steps, line, head, dot } = chart
      let i = 0
      while (i < steps.length && steps[i].x0 <= pos + 0.01) i++
      // everything before the current step in full, plus the current riser
      line.geometry.setDrawRange(0, Math.max(0, i * 4 - 2))
      const y = i * STEP_H
      const from = i ? steps[i - 1].x0 : X_MIN
      const to = Math.max(from, pos)
      const p = head.geometry.attributes.position
      p.setXYZ(0, from, y, BACK)
      p.setXYZ(1, to, y, BACK)
      p.needsUpdate = true
      head.geometry.computeBoundingSphere()
      dot.position.set(to, y, BACK)
      chart.tag.position.set(to - 4.6, y + 1.7, BACK)
      chart.tag.visible = i > 0
      chart.setCount(i)
    }

    fitBoard(dt, f)
    gram?.update(ease)
    skyline.update({ pos, dt, now, mainCamera: camera, focus: f, back: edge.back })
    globe?.update(now, f, ease)
    readout(f)
    scrubHead.style.left = pct(pos)
    composer.render()
  }

  // --- input ---
  const canvas = renderer.domElement
  function onWheel(ev) {
    if (!api.full) return // as the background it is a preview: the page scrolls as usual
    ev.preventDefault()
    const unit = ev.deltaMode === 1 ? 16 : ev.deltaMode === 2 ? 400 : 1
    const delta = (Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX) * unit
    goTo(target + clamp(delta, -120, 120) * 0.07)
  }
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  function pick(ev) {
    const r = canvas.getBoundingClientRect()
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObjects(pickables, false).find((h) => {
      const e = h.object.userData.entry
      return enabled.has(e.kind) && e.mesh.visible
    })
    return hit ? hit.object.userData.entry : null
  }
  // the Instagram post under the pointer (two triangles to a tile)
  function pickPost(ev) {
    if (!gram || !gramOn || !gram.shown) return null
    const r = canvas.getBoundingClientRect()
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    const hit = ray.intersectObject(gram.mesh, false)[0]
    return hit ? gram.list[hit.faceIndex >> 1] : null
  }
  let drag = null
  function onPointerDown(ev) {
    if (ev.button > 0 || !api.full) return // a click on the background expands it (see the root listener)
    drag = { x: ev.clientX, moved: 0 }
    canvas.setPointerCapture(ev.pointerId)
  }
  function onPointerMove(ev) {
    const r = canvas.getBoundingClientRect()
    if (ev.pointerType === 'mouse') {
      pointer.x = ((ev.clientX - r.left) / r.width) * 2 - 1
      pointer.y = -(((ev.clientY - r.top) / r.height) * 2 - 1)
    }
    if (drag) {
      // grab the board and pull it: drag left to move forward in time
      const dx = drag.x - ev.clientX
      drag.moved += Math.abs(dx)
      drag.x = ev.clientX
      if (drag.moved > 6) goTo(target + dx * rig.pxToWorld * rig.zoom)
    } else if (ev.pointerType === 'mouse') {
      const post = pickPost(ev)
      setHoverPost(post)
      canvas.style.cursor = post || !api.full || pick(ev) ? 'pointer' : 'grab'
    }
  }
  function onPointerUp(ev) {
    if (!drag) return
    const wasClick = drag.moved <= 6
    drag = null
    if (wasClick) {
      const post = pickPost(ev)
      if (post) return pinPost(post)
      const e = pick(ev)
      if (e) goTo(e.d)
    }
  }
  function onKey(ev) {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return
    const onControl = ev.target.closest?.('button, a') && (ev.key === ' ' || ev.key === 'Enter')
    let handled = true
    if (ev.key === 'Escape') setFull(false)
    else if (onControl) return // let buttons and links activate normally
    else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown' || ev.key === ' ' || ev.key === 'j' || ev.key === 'PageDown') step(1)
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || ev.key === 'k' || ev.key === 'PageUp') step(-1)
    else if (ev.key === 'Home') goTo(stops[0]?.d ?? MIN)
    else if (ev.key === 'End') goTo(MAX)
    else if (ev.key === 'p') setPlaying(!playing)
    else if (ev.key === 'Tab') return // keep focus inside the dialog, natively
    else handled = false
    // nothing typed here should reach the terminal prompt underneath
    ev.stopPropagation()
    if (handled) ev.preventDefault()
  }
  let scrubbing = false
  const scrubTo = (ev) => {
    const r = track.getBoundingClientRect()
    goTo(clamp((ev.clientX - r.left) / r.width, 0, 1) * total)
  }
  scrub.addEventListener('pointerdown', (ev) => {
    scrubbing = true
    scrub.setPointerCapture(ev.pointerId)
    scrubTo(ev)
  })
  scrub.addEventListener('pointermove', (ev) => { if (scrubbing) scrubTo(ev) })
  const endScrub = () => { scrubbing = false }
  scrub.addEventListener('pointerup', endScrub)
  scrub.addEventListener('pointercancel', endScrub)

  canvas.addEventListener('wheel', onWheel, { passive: false })
  tray.addEventListener('wheel', onWheel, { passive: false }) // scrolling over the tray still moves time
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('pointercancel', () => { drag = null })
  canvas.addEventListener('pointerleave', () => setHoverPost(null))
  playBtn.addEventListener('click', () => {
    setPlaying(!playing)
    if (playing) step(1, { user: false })
  })
  // closing it from the full screen puts it back behind the terminal
  $('.tml-close').addEventListener('click', () => setFull(false))
  // as the background: a click on it (wherever the terminal does not cover it) expands it
  // (only a click that began on the background: the one on [× close] that
  // just shrank it bubbles up here too, and must not expand it again)
  let armed = false
  root.addEventListener('pointerdown', () => { armed = api.open && !api.full })
  root.addEventListener('click', (ev) => {
    if (armed && api.open && !api.full) {
      // (a click on a post keeps it up in the side window instead)
      const post = ev.target === canvas ? pickPost(ev) : null
      post ? pinPost(post) : setFull(true)
    }
    armed = false
  })
  // keep Tab inside the dialog (only while it fills the screen)
  root.addEventListener('focusout', (ev) => {
    if (api.open && api.full && ev.relatedTarget && !root.contains(ev.relatedTarget)) root.focus()
  })

  const onVisibility = () => {
    cancelAnimationFrame(raf)
    if (api.open && !document.hidden) { lastT = performance.now(); raf = requestAnimationFrame(frame) }
  }

  // Two modes: the background behind the terminal, which plays through the
  // story on its own, and the full screen above it, where you drive it.
  let returnFocus = null
  function setFull(on) {
    if (!api.open) return
    api.full = on
    root.classList.toggle('tml-bg', !on)
    document.documentElement.classList.toggle('timeline-on', on)
    document.documentElement.classList.toggle('timeline-bg', !on)
    // as the background it is decoration (the tabs carry the way in)
    root.setAttribute('role', on ? 'dialog' : 'presentation')
    if (on) { root.setAttribute('aria-modal', 'true'); root.removeAttribute('aria-hidden') }
    else { root.removeAttribute('aria-modal'); root.setAttribute('aria-hidden', 'true') }
    root.setAttribute('aria-label', '3D timeline')
    focused = undefined // refresh the panel
    shown = ''
    lastInput = performance.now()
    if (on) {
      setPlaying(false)
      window.addEventListener('keydown', onKey, true)
      returnFocus = root.contains(document.activeElement) ? null : document.activeElement
      root.focus({ preventScroll: true })
    } else {
      window.removeEventListener('keydown', onKey, true)
      setPlaying(!reduceMotion && !held)
      told = undefined // tell the window where it is again
      if (root.contains(document.activeElement)) {
        if (returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
        else document.activeElement.blur()
      }
    }
    resize()
  }
  api.setFull = setFull

  // The terminal's focus (an entry in the list, an open project): glide there
  // and hold, behind the terminal, until it lets go; then play on from there.
  let held = null
  let told // the entry last reported as the timeline's own focus
  const byId = new Map(entries.map((e) => [e.id, e]))
  function follow({ id, source }) {
    if (source !== 'terminal') return
    held = (id && byId.get(id)) || null
    if (!api.open || api.full) return
    if (held) goTo(held.d)
    else { told = undefined; setPlaying(!reduceMotion) }
  }
  onFocus(follow)

  api.show = ({ intro = true, full = false } = {}) => {
    if (api.open) return setFull(full)
    api.open = true
    root.hidden = false
    // start on an empty board and fast-forward: as the background, all the way
    // to now (it loops back to where the story starts from there); opened full
    // screen, to where the story starts. Everything before builds on the way.
    follow(getFocus()) // the terminal may already be looking at something
    const start = held ? held.d : full ? storyD() : MAX
    pos = intro && !reduceMotion ? MIN - 30 : start
    target = start
    window.addEventListener('resize', resize)
    document.addEventListener('visibilitychange', onVisibility)
    setFull(full)
    lastT = performance.now()
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(frame)
  }
  api.close = () => {
    if (!api.open) return
    const wasFull = api.full
    api.open = false
    api.full = false
    cancelAnimationFrame(raf)
    setPlaying(false)
    window.removeEventListener('resize', resize)
    window.removeEventListener('keydown', onKey, true)
    document.removeEventListener('visibilitychange', onVisibility)
    root.hidden = true
    root.classList.remove('tml-bg')
    document.documentElement.classList.remove('timeline-on', 'timeline-bg')
    // it is not playing anything any more
    told = undefined
    if (getFocus().source === 'timeline') setFocus(null, 'timeline')
    if (wasFull && returnFocus && returnFocus.isConnected) returnFocus.focus({ preventScroll: true })
  }
  root.hidden = true
  return api
}
