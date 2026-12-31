// Skylines behind the 3D timeline: the city that was home (or work) at that
// point, drawn as a boxy wireframe standing on the board's far edge.
//
// The board's camera looks down at it, so anything far behind the board falls
// out of the top of the frame. The skyline therefore has a scene and a camera of
// its own, rendered first as a backdrop: a level camera whose horizon is shifted
// (a lens shift, so verticals stay vertical) onto wherever the board's back
// edge lands on screen.
//
// Each city is a set of real landmarks at their real positions, filled in with
// generated blocks. A role's office (src/data/offices.json) is a building in its
// city: while that role is running, the city slides so its office stands behind
// the playhead, lit amber with its name over it, and drifts slower than the
// board as you move on (parallax). A move to a new city sinks the old skyline
// and raises the new one.
import * as THREE from 'three'

const H = 0.12 // world units per metre of height (heights are exaggerated ~2×)
const FOOT = 0.1 // per metre of footprint
const FLOOR = 3.9 // metres per storey
const EYE = 1.5 // the skyline camera's height above the ground
const REF = 420 // the distance drift is measured at
const DRIFT = 0.3 // the skyline moves this much for each unit the board moves
const RISE = 80 // how far a city sinks when it is not the one shown

// the view of each city: [right, depth] from (east, north) metres
const LOOK = {
  N: (e, n) => [e, n],
  E: (e, n) => [-n, e],
  W: (e, n) => [n, -e],
}

// [name, lat, lon, height m, width m, depth m, shape, options]
export const CITIES = {
  dallas: {
    name: 'Dallas', lat: 32.7805, lon: -96.801, look: 'E', spread: 0.07, dist: 400, heart: 'Reunion Tower',
    fill: { n: 90, radius: 1400, maxH: 150, seed: 7 },
    landmarks: [
      ['Bank of America Plaza', 32.7787, -96.8056, 281, 60, 45, 'box', { mull: 2 }],
      ['Renaissance Tower', 32.7845, -96.799, 270, 50, 50, 'xbrace', { roof: 0.8 }],
      ['Comerica Bank Tower', 32.784, -96.8017, 240, 55, 45, 'gable', { eave: 0.86 }],
      ['JPMorgan Chase Tower', 32.786, -96.7985, 224, 50, 50, 'tiers', { t: [[1, 0.84], [0.72, 1]] }],
      ['Fountain Place', 32.7843, -96.8051, 220, 55, 55, 'wedge'],
      ['Thanksgiving Tower', 32.7823, -96.7996, 196, 50, 40, 'box'],
      ['1700 Pacific', 32.7838, -96.7966, 189, 45, 45, 'box'],
      ['Magnolia Building', 32.7804, -96.7987, 122, 30, 30, 'tiers', { t: [[1, 0.82], [0.45, 1]] }],
      ['Reunion Tower', 32.7755, -96.8089, 171, 36, 36, 'ball'],
    ],
  },
  chicago: {
    name: 'Chicago', lat: 41.883, lon: -87.63, look: 'N', spread: 0.06, dist: 490, heart: 'Willis Tower',
    fill: { n: 160, radius: 2300, maxH: 180, seed: 3 },
    // the lake, and Grant Park between Michigan Avenue and the lake
    land: (e, n) => e < 1180 && !(e > 420 && n > -1100 && n < 150),
    landmarks: [
      ['Willis Tower', 41.8789, -87.6359, 442, 68, 68, 'willis', { ant: 85 }],
      ['Trump International', 41.8889, -87.6264, 423, 50, 40, 'tiers', { t: [[1, 0.36], [0.82, 0.6], [0.64, 0.85]], spire: true }],
      ['St. Regis', 41.8875, -87.6196, 363, 45, 30, 'tiers', { t: [[1, 0.45], [0.85, 0.75], [0.7, 1]] }],
      ['Aon Center', 41.8853, -87.6215, 346, 59, 59, 'box', { mull: 3 }],
      ['875 N Michigan', 41.8988, -87.6229, 344, 80, 50, 'hancock', { ant: 110 }],
      ['Franklin Center', 41.879, -87.6338, 307, 50, 50, 'tiers', { t: [[1, 0.55], [0.8, 0.8], [0.6, 1]] }],
      ['Two Prudential Plaza', 41.8847, -87.6217, 303, 40, 40, 'pyramid'],
      ['311 South Wacker', 41.8774, -87.6364, 293, 50, 50, 'crown'],
      ['Chase Tower', 41.8814, -87.6297, 259, 60, 35, 'box'],
      ['900 North Michigan', 41.8994, -87.6248, 265, 60, 45, 'tiers', { t: [[1, 0.3], [0.7, 1]] }],
      ['Water Tower Place', 41.8977, -87.6241, 262, 40, 30, 'tiers', { t: [[1.6, 0.12], [1, 1]] }],
      ['110 North Wacker', 41.884, -87.6368, 245, 55, 45, 'box'],
      ['Marina City', 41.8879, -87.6286, 179, 32, 32, 'cylinder'],
      ['Marina City', 41.888, -87.6294, 179, 32, 32, 'cylinder'],
      ['Merchandise Mart', 41.8885, -87.6354, 100, 180, 120, 'tiers', { t: [[1, 0.75], [0.4, 1]] }],
      ['Chicago Board of Trade', 41.8779, -87.6324, 184, 50, 50, 'spire'],
      ['Wrigley Building', 41.8893, -87.6246, 130, 40, 30, 'spire'],
    ],
  },
  // the far western suburbs: houses and trees, Chicago on the horizon
  suburbs: {
    name: 'Illinois', lat: 42.04, lon: -88.28, look: 'E', spread: 0.006, dist: 70, heart: 'water tower',
    hScale: 0.3, foot: 0.12, suburb: true,
    landmarks: [['water tower', 42.04, -88.276, 26, 10, 10, 'tower']],
  },
  denver: {
    name: 'Denver', lat: 39.7465, lon: -104.992, look: 'W', spread: 0.07, dist: 410, heart: 'Republic Plaza',
    fill: { n: 90, radius: 1400, maxH: 140, seed: 5 }, mountains: true,
    // real peaks in the range behind it, at their bearing from downtown: a
    // summit on the timeline with the same name lights its peak once climbed
    // [name, lat, lon, feet]
    peaks: [
      ['Longs Peak', 40.255, -105.6151, 14259],
      ['Mt. Bierstadt', 39.5827, -105.6686, 14066],
      ['Grays Peak', 39.6339, -105.8176, 14275],
      ['Torreys Peak', 39.6428, -105.8212, 14272],
      ['Mt. Democrat', 39.3396, -106.1399, 14154],
    ],
    landmarks: [
      ['Republic Plaza', 39.7438, -104.9903, 217, 55, 45, 'box'],
      ['Wells Fargo Center', 39.7449, -104.9874, 213, 65, 40, 'arch', { eave: 0.68 }],
      ['1801 California', 39.7476, -104.9887, 216, 50, 40, 'gable', { eave: 0.9 }],
      ['Four Seasons', 39.7476, -104.9965, 196, 45, 35, 'box'],
      ['17th Street Plaza', 39.7493, -104.992, 133, 50, 40, 'box'],
      ['Brooks Tower', 39.7476, -104.9958, 128, 40, 25, 'box'],
      ['Daniels & Fisher Tower', 39.7484, -104.9967, 99, 14, 14, 'spire'],
      ['Colorado State Capitol', 39.7393, -104.9848, 83, 110, 60, 'dome'],
    ],
  },
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
function rng(seed) {
  let s = seed >>> 0 || 1
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}
const norm = (name) => name.toLowerCase().replace(/^(mt\.?|mount)\s+/, '').replace(/\s+(peak|mountain)$/, '').trim()
// a summit whose peak stands in a city's range is drawn there, not on the board
export const peakInBackdrop = (name) =>
  Object.values(CITIES).some((c) => (c.peaks || []).some(([n]) => norm(n) === norm(name)))
const hash = (str) => [...str].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7)
const metres = (def, lat, lon) => [
  (lon - def.lon) * 111320 * Math.cos((def.lat * Math.PI) / 180),
  (lat - def.lat) * 110540,
]

// ---------- geometry: lines (with vertex colours) and a dark fill that hides what is behind ----------
class Sketch {
  constructor() { this.p = []; this.c = []; this.f = [] }
  seg(a, b, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2])
    this.c.push(col.r, col.g, col.b, col.r, col.g, col.b)
  }
  path(pts, col, closed = false) {
    for (let i = 0; i + 1 < pts.length; i++) this.seg(pts[i], pts[i + 1], col)
    if (closed) this.seg(pts[pts.length - 1], pts[0], col)
  }
  tri(a, b, c) { this.f.push(...a, ...b, ...c) }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d) }
  lines(mat) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3))
    return new THREE.LineSegments(g, mat)
  }
  fill(mat) {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.f, 3))
    return new THREE.Mesh(g, mat)
  }
}

// a block with vertical walls; `tops` are the roof heights at its four corners
// (near-left, near-right, far-right, far-left), so a roof can slope
function block(s, x0, x1, zn, zf, y0, tops, col, { win = true, mull = 1 } = {}) {
  const b = [[x0, y0, zn], [x1, y0, zn], [x1, y0, zf], [x0, y0, zf]]
  const t = b.map((p, i) => [p[0], tops[i], p[2]])
  s.path(b, col, true)
  s.path(t, col, true)
  for (let i = 0; i < 4; i++) s.seg(b[i], t[i], col)
  s.quad(b[0], b[1], t[1], t[0])
  s.quad(b[1], b[2], t[2], t[1])
  s.quad(b[2], b[3], t[3], t[2])
  s.quad(b[3], b[0], t[0], t[3])
  s.quad(t[0], t[1], t[2], t[3])
  if (!win) return
  // windows on the face toward you: a line every few floors, and mullions
  const dim = col.clone().multiplyScalar(0.42)
  const top = Math.min(tops[0], tops[1]) - 0.3
  const step = 4 * FLOOR * H
  for (let y = y0 + step; y < top; y += step) s.seg([x0, y, zn], [x1, y, zn], dim)
  const m = Math.max(1, Math.round(((x1 - x0) / 2.2) * mull))
  for (let k = 1; k < m; k++) {
    const x = x0 + ((x1 - x0) * k) / m
    s.seg([x, y0, zn], [x, top, zn], dim)
  }
}
const box = (s, x0, x1, zn, zf, y0, y1, col, o) => block(s, x0, x1, zn, zf, y0, [y1, y1, y1, y1], col, o)

function ring(cx, y, cz, r, n = 16) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r]
  })
}
function cylinder(s, cx, cz, r, y0, y1, col, { rings = 8, n = 16 } = {}) {
  const bands = []
  for (let k = 0; k <= rings; k++) bands.push(ring(cx, y0 + ((y1 - y0) * k) / rings, cz, r, n))
  for (const b of bands) s.path(b, col, true)
  const a = bands[0]
  const z = bands[rings]
  for (let i = 0; i < n; i += 2) s.seg(a[i], z[i], col)
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    s.quad(a[i], a[j], z[j], z[i])
  }
  for (let i = 1; i + 1 < n; i++) s.tri(z[0], z[i], z[i + 1])
}
// a ball of triangles (Reunion Tower's, a water tower's tank, a tree, a dome)
function ball(s, cx, cy, cz, r, col, { detail = 1, half = false, sy = 1 } = {}) {
  const geo = new THREE.IcosahedronGeometry(r, detail)
  geo.scale(1, sy, 1)
  const keep = (y) => !half || y >= -1e-3
  const e = new THREE.EdgesGeometry(geo, 1).attributes.position.array
  for (let i = 0; i < e.length; i += 6) {
    if (!keep(e[i + 1]) || !keep(e[i + 4])) continue
    s.seg([cx + e[i], cy + e[i + 1], cz + e[i + 2]], [cx + e[i + 3], cy + e[i + 4], cz + e[i + 5]], col)
  }
  const p = geo.attributes.position.array
  for (let i = 0; i < p.length; i += 9) {
    if (half && (p[i + 1] < -1e-3 || p[i + 4] < -1e-3 || p[i + 7] < -1e-3)) continue
    s.tri([cx + p[i], cy + p[i + 1], cz + p[i + 2]], [cx + p[i + 3], cy + p[i + 4], cz + p[i + 5]], [cx + p[i + 6], cy + p[i + 7], cz + p[i + 8]])
  }
}

// one building, from its spec: { x, depth, w, d, h, shape, o }
function draw(s, b, col) {
  const { x, w, d, h, o = {} } = b
  const zc = -b.depth
  const foot = (f = 1, fd = f) => [x - (w * f) / 2, x + (w * f) / 2, zc + (d * fd) / 2, zc - (d * fd) / 2]
  const [x0, x1, zn, zf] = foot()
  const mull = o.mull || 1
  const mast = (ax, az, y, len) => s.seg([ax, y, az], [ax, y + len, az], col)
  // a little plant room on the roof of a plain block
  const plant = (y) => {
    if (!o.plant) return
    const [a, c, n, f] = foot(0.4)
    box(s, a, c, n, f, y, y + 0.9, col, { win: false })
  }
  switch (b.shape) {
    case 'tiers': {
      let y = 0
      for (const [f, top] of o.t) {
        const [a, c, n, fz] = foot(f)
        box(s, a, c, n, fz, y, top * h, col, { mull })
        y = top * h
      }
      if (o.spire) mast(x, zc, y, h - y)
      else plant(y)
      break
    }
    case 'willis': {
      // nine square tubes, cut off at four heights; two masts on the tallest
      const g = [[0.47, 0.83, 0.61], [0.61, 1, 1], [0.47, 0.83, 0.61]]
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const a = x0 + (w * c) / 3
          const n = zn - (d * r) / 3
          box(s, a, a + w / 3, n, n - d / 3, 0, g[r][c] * h, col)
        }
      }
      mast(x0 + w / 3 + w / 12, zc - d / 3, h, o.ant * H)
      mast(x0 + (2 * w) / 3 - w / 12, zc - d / 3, h, o.ant * H)
      break
    }
    case 'hancock': {
      // a tapering tower, braced with Xs, two masts
      const k = 0.62
      const bot = [[x0, 0, zn], [x1, 0, zn], [x1, 0, zf], [x0, 0, zf]]
      const top = bot.map(([px, , pz]) => [x + (px - x) * k, h, zc + (pz - zc) * k])
      s.path(bot, col, true)
      s.path(top, col, true)
      for (let i = 0; i < 4; i++) {
        s.seg(bot[i], top[i], col)
        s.quad(bot[i], bot[(i + 1) % 4], top[(i + 1) % 4], top[i])
      }
      s.quad(top[0], top[1], top[2], top[3])
      const lerp = (a, c, u) => a.map((v, i) => v + (c[i] - v) * u)
      for (let i = 0; i < 5; i++) {
        const u0 = i / 5
        const u1 = (i + 1) / 5
        const L0 = lerp(bot[0], top[0], u0), R0 = lerp(bot[1], top[1], u0)
        const L1 = lerp(bot[0], top[0], u1), R1 = lerp(bot[1], top[1], u1)
        s.seg(L0, R1, col)
        s.seg(R0, L1, col)
        s.seg(L1, R1, col)
      }
      mast(x - w * 0.12, zc, h, o.ant * H)
      mast(x + w * 0.12, zc, h, o.ant * H * 0.95)
      break
    }
    case 'pyramid': {
      // chevron setbacks up to a point, and a mast
      box(s, x0, x1, zn, zf, 0, 0.72 * h, col)
      const [a, c, n, f] = foot(0.84)
      box(s, a, c, n, f, 0.72 * h, 0.8 * h, col, { win: false })
      const apex = [x, 0.94 * h, zc]
      const base = [[a, 0.8 * h, n], [c, 0.8 * h, n], [c, 0.8 * h, f], [a, 0.8 * h, f]]
      for (let i = 0; i < 4; i++) {
        s.seg(base[i], apex, col)
        s.tri(base[i], base[(i + 1) % 4], apex)
      }
      mast(x, zc, 0.94 * h, 0.06 * h)
      break
    }
    case 'crown': {
      box(s, x0, x1, zn, zf, 0, 0.86 * h, col)
      cylinder(s, x, zc, w * 0.34, 0.86 * h, h, col, { rings: 3 })
      break
    }
    case 'cylinder': {
      // a corncob: a ring every few floors
      cylinder(s, x, zc, w / 2, 0, h, col, { rings: Math.round(h / 2.2) })
      break
    }
    case 'ball': {
      // three legs up to a ball, a mast on top
      const r = w * 0.55
      const cy = h - r
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.3
        s.seg([x + Math.cos(a) * w * 0.25, 0, zc + Math.sin(a) * w * 0.25], [x, cy - r * 0.6, zc], col)
      }
      cylinder(s, x, zc, w * 0.12, 0, cy - r * 0.6, col, { rings: 4, n: 8 })
      ball(s, x, cy, zc, r, col)
      mast(x, zc, h, r * 0.5)
      break
    }
    case 'xbrace': {
      const roof = (o.roof || 1) * h
      box(s, x0, x1, zn, zf, 0, roof, col)
      const mid = roof * 0.5
      for (const [ya, yb] of [[0, mid], [mid, roof]]) {
        s.seg([x0, ya, zn], [x1, yb, zn], col)
        s.seg([x1, ya, zn], [x0, yb, zn], col)
      }
      mast(x - w * 0.18, zc, roof, h - roof)
      mast(x + w * 0.18, zc, roof, (h - roof) * 0.85)
      break
    }
    case 'gable': {
      const eave = (o.eave || 0.6) * h
      box(s, x0, x1, zn, zf, 0, eave, col, { win: !o.house, mull })
      const fl = [x0, eave, zn], fr = [x1, eave, zn], fa = [x, h, zn]
      const bl = [x0, eave, zf], br = [x1, eave, zf], ba = [x, h, zf]
      s.path([fl, fa, fr], col)
      s.path([bl, ba, br], col)
      s.seg(fa, ba, col)
      s.tri(fl, fr, fa)
      s.tri(bl, br, ba)
      s.quad(fl, fa, ba, bl)
      s.quad(fr, fa, ba, br)
      if (o.house) {
        // a door and a window
        const dw = w * 0.14
        s.path([[x - w * 0.25 - dw / 2, 0, zn], [x - w * 0.25 - dw / 2, eave * 0.7, zn], [x - w * 0.25 + dw / 2, eave * 0.7, zn], [x - w * 0.25 + dw / 2, 0, zn]], col)
        s.path([[x + w * 0.1, eave * 0.35, zn], [x + w * 0.35, eave * 0.35, zn], [x + w * 0.35, eave * 0.75, zn], [x + w * 0.1, eave * 0.75, zn]], col, true)
      }
      break
    }
    case 'arch': {
      // a rounded top, front and back, tied together
      const eave = (o.eave || 0.7) * h
      box(s, x0, x1, zn, zf, 0, eave, col)
      const N = 14
      const arc = (z) => Array.from({ length: N + 1 }, (_, i) => {
        const u = i / N
        return [x0 + w * u, eave + (h - eave) * Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)), z]
      })
      const fa = arc(zn)
      const ba = arc(zf)
      s.path(fa, col)
      s.path(ba, col)
      for (let i = 0; i <= N; i += 2) s.seg(fa[i], ba[i], col)
      for (let i = 0; i < N; i++) {
        s.tri([x, eave, zn], fa[i], fa[i + 1])
        s.tri([x, eave, zf], ba[i], ba[i + 1])
        s.quad(fa[i], fa[i + 1], ba[i + 1], ba[i])
      }
      break
    }
    case 'wedge': {
      block(s, x0, x1, zn, zf, 0, [0.6 * h, 0.6 * h, 0.6 * h, 0.6 * h], col)
      // the top cut on a slant, rising to its highest corner
      const [a, c, n, f] = foot(0.9)
      block(s, a, c, n, f, 0.6 * h, [h, 0.66 * h, 0.62 * h, 0.82 * h], col, { win: false })
      break
    }
    case 'spire': {
      box(s, x0, x1, zn, zf, 0, 0.8 * h, col)
      const [a, c, n, f] = foot(0.7)
      const base = [[a, 0.8 * h, n], [c, 0.8 * h, n], [c, 0.8 * h, f], [a, 0.8 * h, f]]
      const apex = [x, h, zc]
      for (let i = 0; i < 4; i++) {
        s.seg(base[i], apex, col)
        s.tri(base[i], base[(i + 1) % 4], apex)
      }
      break
    }
    case 'dome': {
      // a wide base, a drum, a dome, a lantern
      box(s, x0, x1, zn, zf, 0, 0.36 * h, col)
      const r = Math.min(w, d) * 0.22
      cylinder(s, x, zc, r, 0.36 * h, 0.6 * h, col, { rings: 2 })
      ball(s, x, 0.6 * h, zc, r, col, { half: true, sy: 1.2 })
      mast(x, zc, 0.6 * h + r * 1.2, h - 0.6 * h - r * 1.2)
      break
    }
    case 'tower': {
      // four legs and a tank
      const ty = 0.62 * h
      for (const [px, pz] of [[x0, zn], [x1, zn], [x1, zf], [x0, zf]]) s.seg([px, 0, pz], [x + (px - x) * 0.4, ty, zc + (pz - zc) * 0.4], col)
      s.seg([x0, ty * 0.5, zn], [x1, ty * 0.5, zn], col)
      ball(s, x, ty + w * 0.32, zc, w * 0.55, col, { sy: 0.65 })
      mast(x, zc, ty + w * 0.7, h - ty - w * 0.7)
      break
    }
    case 'tree': {
      s.seg([x, 0, zc], [x, h * 0.45, zc], col)
      ball(s, x, h * 0.62, zc, w / 2, col, { detail: 0, sy: 1.15 })
      break
    }
    default: {
      box(s, x0, x1, zn, zf, 0, h, col, { mull })
      plant(h)
    }
  }
}

// ---------- planning: where every building of a city goes ----------
function plan(key, look = null) {
  const def = CITIES[key]
  const hs = def.hScale || H
  const fs = def.foot || FOOT
  const view = LOOK[look || def.look]
  const place = (lat, lon) => view(...metres(def, lat, lon)).map((v) => v * def.spread)
  const specs = []
  const free = (x, depth, w, d, pad = 0.3) =>
    !specs.some((b) => Math.abs(b.x - x) < (b.w + w) / 2 + pad && Math.abs(b.depth - depth) < (b.d + d) / 2 + pad)
  for (const [name, lat, lon, h, w, d, shape, o] of def.landmarks) {
    const [x, depth] = place(lat, lon)
    specs.push({ name, x, depth, w: w * fs, d: d * fs, h: h * hs, shape, o: o || {}, mark: true })
  }
  if (def.fill) {
    const { n, radius, maxH, seed } = def.fill
    const rand = rng(seed)
    for (let tries = 0, made = 0; made < n && tries < n * 30; tries++) {
      const a = rand() * Math.PI * 2
      const r = radius * Math.pow(rand(), 0.85)
      const e = Math.cos(a) * r
      const nn = Math.sin(a) * r * 0.8
      if (def.land && !def.land(e, nn)) continue
      const [x, depth] = view(e, nn).map((v) => v * def.spread)
      const w = (22 + rand() * 45) * fs
      const d = (22 + rand() * 40) * fs
      if (!free(x, depth, w, d)) continue
      const fall = Math.exp(-2.2 * (r / radius) ** 2)
      const h = Math.max(2, maxH * hs * (0.12 + 0.88 * rand() ** 2) * fall)
      const pick = rand()
      const shape = pick < 0.22 && h > 6 ? 'tiers' : pick < 0.27 ? 'gable' : 'box'
      const o = shape === 'tiers'
        ? { t: [[1, 0.55 + rand() * 0.25], [0.6 + rand() * 0.25, 1]] }
        : shape === 'gable' ? { eave: 0.9 } : { plant: rand() < 0.4 }
      specs.push({ x, depth, w, d, h, shape, o, fill: true })
      made++
    }
  }
  if (def.suburb) {
    // rows of houses, trees between them, a strip of shops
    const rand = rng(17)
    for (let tries = 0, made = 0; made < 170 && tries < 4000; tries++) {
      const x = (rand() - 0.5) * 520
      const depth = rand() ** 1.4 * 150
      const kind = rand()
      if (kind < 0.62) {
        const w = 2.6 + rand() * 1.6
        const d = 2.4 + rand()
        if (!free(x, depth, w, d, 0.8)) continue
        specs.push({ x, depth, w, d, h: 2.2 + rand() * 1.1, shape: 'gable', o: { eave: 0.58, house: true }, fill: true })
      } else if (kind < 0.92) {
        if (!free(x, depth, 1.6, 1.6, 0.2)) continue
        specs.push({ x, depth, w: 1.6 + rand() * 1.2, d: 1.6, h: 2.6 + rand() * 2.4, shape: 'tree' })
      } else {
        const w = 7 + rand() * 9
        if (!free(x, depth, w, 4, 1)) continue
        specs.push({ x, depth, w, d: 4, h: 1.8 + rand() * 1.4, shape: 'box', o: { plant: rand() < 0.5 }, fill: true, shop: true })
      }
      made++
    }
  }
  return { def, specs, place, free }
}

// a label to stand over an office: its name, and where it is
function officeLabel(name, line2, mono, color = '#ffb000') {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 160
  const ctx = canvas.getContext('2d')
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `700 64px ${mono}`
  ctx.fillStyle = color
  ctx.fillText(name.toUpperCase(), 320, 52, 620)
  ctx.font = `500 40px ${mono}`
  ctx.fillStyle = '#c8ffc8'
  ctx.fillText(line2, 320, 118, 620)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
}

// ---------- the view ----------
// entries: laid-out timeline entries (x0, x1, d, kind, id) · places: home stops
// with world x · offices: src/data/offices.json · back: the board's far edge (z)
export function createSkyline({ renderer, entries, places, offices = {}, back, mono, reduceMotion }) {
  renderer.localClippingEnabled = true
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(36, 1, 1, 6000)
  camera.position.set(0, EYE, 0)
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)] // nothing shows below the ground

  const C_LINE = new THREE.Color(0.06, 0.42, 0.12)
  const C_MARK = new THREE.Color(0.1, 0.62, 0.18)
  const C_FAR = new THREE.Color(0.06, 0.36, 0.11)
  const AMBER = new THREE.Color('#ffb000').multiplyScalar(1.6)
  const SNOW = new THREE.Color('#e8f0ff').multiplyScalar(1.5) // a summit's colour on the board
  const fade = (col, depth) => col.clone().multiplyScalar(clamp(1 - (depth + 60) / 900, 0.4, 1))

  const homeAt = (x) => places.filter((p) => p.x <= x + 0.01).pop() || places[0]

  // which office each role / school is in: a real one (coordinates in
  // offices.json), remote, or — until its address is known — a stand-in, one of
  // the generated blocks of the city it started in
  const nearestCity = (lat, lon) => {
    let best = null
    for (const [key, def] of Object.entries(CITIES)) {
      const [e, n] = metres(def, lat, lon)
      const km = Math.hypot(e, n) / 1000
      if (km < 80 && (!best || km < best.km)) best = { key, km }
    }
    return best?.key || null
  }
  const plans = Object.fromEntries(Object.keys(CITIES).map((k) => [k, plan(k)]))
  const offs = new Map() // entry id → { city, spec, real }
  const anchorable = entries.filter((e) => ['role', 'consulting', 'education'].includes(e.kind))
  for (const e of anchorable) {
    const o = offices[e.id]
    if (!o || o.remote) continue
    const real = Number.isFinite(o.lat) && Number.isFinite(o.lon)
    if (real) {
      const city = nearestCity(o.lat, o.lon)
      if (!city) continue
      const P = plans[city]
      const [x, depth] = P.place(o.lat, o.lon)
      // a landmark at that address becomes the office; otherwise one is built there
      let spec = P.specs.find((b) => b.mark && Math.hypot(b.x - x, b.depth - depth) < 60 * P.def.spread)
      if (!spec) {
        const hs = P.def.hScale || H
        const fs = P.def.foot || FOOT
        spec = { x, depth, w: 34 * fs, d: 30 * fs, h: (o.floors || 10) * FLOOR * hs, shape: 'box', o: { plant: true } }
        // the generated blocks give way to it
        P.specs = P.specs.filter((b) => !b.fill || Math.abs(b.x - x) > (b.w + spec.w) / 2 + 0.3 || Math.abs(b.depth - depth) > (b.d + spec.d) / 2 + 0.3)
        P.specs.push(spec)
      }
      offs.set(e.id, { city, spec, real: true, name: o.name || e.company || e.title, where: o.address || P.def.name })
    } else if (e.kind !== 'education') {
      const city = homeAt(e.x0)?.skyline
      const P = plans[city]
      if (!P) continue
      const taken = new Set([...offs.values()].map((v) => v.spec))
      const pool = P.specs.filter((b) => (b.fill && !taken.has(b) && (P.def.suburb ? b.shop : b.h > 6 && Math.abs(b.x) < 70 && Math.abs(b.depth) < 70)))
      if (!pool.length) continue
      const spec = pool[hash(e.id) % pool.length]
      offs.set(e.id, { city, spec, real: false, name: o.name || e.company || e.title, where: `${P.def.name} · address tbd` })
    }
  }

  // build each city: one batch of lines and fill, plus each office on its own
  const cities = {}
  for (const [key, P] of Object.entries(plans)) {
    const group = new THREE.Group()
    group.visible = false
    const lineMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, toneMapped: false, clippingPlanes: clip })
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0x030b05, transparent: true, toneMapped: false, clippingPlanes: clip,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    })
    const s = new Sketch()
    const officeSpecs = new Set([...offs.values()].filter((v) => v.city === key).map((v) => v.spec))
    for (const b of P.specs) if (!officeSpecs.has(b)) draw(s, b, fade(b.mark ? C_MARK : C_LINE, b.depth))
    // the ground it stands on
    s.seg([-900, 0.02, 0], [900, 0.02, 0], fade(C_LINE, 0))
    if (key === 'suburbs') {
      // Chicago, far off on the horizon to the east
      const far = plan('chicago', 'E')
      for (const b of far.specs) draw(s, { ...b, depth: b.depth + 700 }, fade(C_FAR, 700))
    }
    const peaks = []
    if (P.def.mountains) {
      // the Front Range, behind it all; the named peaks stand above the rest
      const rand = rng(23)
      const D = 800
      const view = LOOK[P.def.look]
      for (const [name, lat, lon, ft] of P.def.peaks || []) {
        const [right, depth] = view(...metres(P.def, lat, lon))
        const x = Math.tan(Math.atan2(right, depth)) * D
        const climbs = entries.filter((e) => e.peak && norm(e.peak.name) === norm(name))
        peaks.push({ name, ft, x, h: 60 + (ft - 14000) / 22, climbs, sketch: new Sketch() })
      }
      const xs = []
      for (let x = -1400; x <= 1400; x += 14 + rand() * 12) xs.push(x)
      for (const pk of peaks) xs.push(pk.x)
      xs.sort((a, b) => a - b)
      const ridge = xs.map((x, k) => {
        const big = Math.sin(x * 0.006) * 0.5 + Math.sin(x * 0.017 + 1) * 0.3 + 0.8
        let y = 10 + big * 24 + rand() * 8 + (k % 3 === 0 ? rand() * 10 : 0)
        let owner = null
        for (const pk of peaks) {
          const py = pk.h - Math.abs(x - pk.x) * 0.75
          if (py > y) { y = py; owner = pk }
        }
        const top = peaks.find((pk) => pk.x === x)
        return { p: [x, y, top ? -D : -D - rand() * 60], owner }
      })
      const col = fade(C_FAR, D)
      const white = new THREE.Color(1, 1, 1)
      for (let i = 0; i + 1 < ridge.length; i++) {
        const a = ridge[i]
        const b = ridge[i + 1]
        // a peak's own flanks are drawn on their own, so they can light up
        const own = a.owner && a.owner === b.owner ? a.owner : null
        const sk = own ? own.sketch : s
        const foot = [(a.p[0] + b.p[0]) / 2 + (rand() - 0.5) * 20, 0, Math.min(a.p[2], b.p[2]) + 30]
        sk.seg(a.p, b.p, own ? white : col)
        sk.seg(a.p, foot, own ? white.clone().multiplyScalar(0.55) : col.clone().multiplyScalar(0.6))
        s.tri([a.p[0], 0, a.p[2]], [b.p[0], 0, b.p[2]], b.p)
        s.tri([a.p[0], 0, a.p[2]], b.p, a.p)
      }
    }
    const lines = s.lines(lineMat)
    const fill = s.fill(fillMat)
    group.add(fill, lines)
    const offices = []
    for (const v of offs.values()) {
      if (v.city !== key || offices.some((o) => o.spec === v.spec)) continue
      const os = new Sketch()
      draw(os, v.spec, new THREE.Color(1, 1, 1))
      const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, toneMapped: false, clippingPlanes: clip })
      const ofill = new THREE.MeshBasicMaterial({
        color: 0x030b05, transparent: true, toneMapped: false, clippingPlanes: clip,
        polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
      })
      const top = v.spec.h + (v.spec.o.ant ? v.spec.o.ant * H : 0)
      const dist = P.def.dist + v.spec.depth
      // the beacon over it, and its name
      const beacon = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([v.spec.x, top + 0.6, -v.spec.depth, v.spec.x, top + dist * 0.03, -v.spec.depth], 3)),
        new THREE.LineBasicMaterial({ color: AMBER, transparent: true, opacity: 0, toneMapped: false })
      )
      const lh = dist * 0.028
      const label = new THREE.Mesh(new THREE.PlaneGeometry(lh * 4, lh), officeLabel(v.name, v.where, mono))
      label.position.set(v.spec.x, top + dist * 0.03 + lh * 0.6, -v.spec.depth)
      group.add(os.fill(ofill), os.lines(mat), beacon, label)
      offices.push({ spec: v.spec, mat, ofill, beacon, label, lit: 0, base: fade(C_MARK, v.spec.depth) })
    }
    // each named peak: its flanks, a flag once climbed, its name while in focus
    for (const pk of peaks) {
      const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, toneMapped: false, clippingPlanes: clip })
      const top = [pk.x, pk.h, -800]
      const pole = pk.h * 0.16
      const flag = new Sketch()
      flag.seg(top, [pk.x, pk.h + pole, -800], new THREE.Color(1, 1, 1))
      flag.path([[pk.x, pk.h + pole, -800], [pk.x + pole * 0.7, pk.h + pole * 0.82, -800], [pk.x, pk.h + pole * 0.64, -800]], new THREE.Color(1, 1, 1))
      const flagLines = flag.lines(new THREE.LineBasicMaterial({ vertexColors: true, color: SNOW, transparent: true, opacity: 0, toneMapped: false }))
      const dist = P.def.dist + 800
      const lh = dist * 0.028
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(lh * 4, lh),
        officeLabel(pk.name, `${Number(pk.ft).toLocaleString('en-US')}′ · ${pk.climbs[0]?.peak.range || 'Front Range'}`, mono, '#e8f0ff')
      )
      label.position.set(pk.x, pk.h + pole + lh * 0.8, -800)
      group.add(pk.sketch.lines(mat), flagLines, label)
      Object.assign(pk, { mat, flagLines, label, lit: 0, up: 0, spec: { x: pk.x, depth: 800 }, base: fade(C_FAR, 800) })
      delete pk.sketch
    }
    // the heart of the city: where it is anchored when no office is
    const heart = P.specs.find((b) => b.name === P.def.heart) || { x: 0, depth: 0 }
    group.position.z = -P.def.dist
    scene.add(group)
    cities[key] = { key, def: P.def, group, lineMat, fillMat, offices, peaks, heart, vis: 0, ox: 0, fresh: true }
  }

  // stars, far beyond everything
  const stars = (() => {
    const N = 1100
    const pos = new Float32Array(N * 3)
    const rand = rng(41)
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rand() - 0.5) * 5200
      pos[i * 3 + 1] = 10 + rand() * 1100
      pos[i * 3 + 2] = -2200 - rand() * 800
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    const points = new THREE.Points(geo, new THREE.PointsMaterial({
      color: new THREE.Color(0.45, 1.0, 0.55), size: 1.6, sizeAttenuation: false,
      transparent: true, opacity: 0.6, toneMapped: false,
    }))
    scene.add(points)
    return points
  })()

  const roleRank = { role: 0, consulting: 1, education: 2 }
  // what the skyline is anchored on at x: the office of the role running then
  // (a role before consulting before school), else the heart of home
  function anchorAt(x, focus) {
    const home = homeAt(x)
    // a summit in focus turns the view to its peak in the range behind
    const c0 = cities[home?.skyline]
    const pk = focus?.peak && c0?.peaks.find((p) => p.climbs.includes(focus))
    // (a little left of the playhead, clear of the board's blocks there)
    if (pk) return { city: c0.key, spec: pk.spec, d: focus.d, shift: -0.28 }
    let best = null
    for (const e of anchorable) {
      if (!offs.has(e.id) || e.x0 > x + 0.01 || x > e.x1 + 0.01) continue
      if (!best || roleRank[e.kind] < roleRank[best.kind] || (roleRank[e.kind] === roleRank[best.kind] && e.x0 > best.x0)) best = e
    }
    const o = best && offs.get(best.id)
    // a stand-in office does not follow you to a new city
    if (o && (o.real || o.city === home?.skyline)) return { city: o.city, spec: o.spec, d: best.d }
    const c = cities[home?.skyline]
    return c ? { city: c.key, spec: c.heart, d: home.x } : null
  }

  const v = new THREE.Vector3()
  return {
    scene,
    camera,
    resize(fov, aspect) {
      camera.fov = fov
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    },
    update({ pos, dt, now, mainCamera, focus, back: edgeZ = back }) {
      // stand the skyline on the board's far edge, under the playhead
      mainCamera.updateMatrixWorld()
      v.set(pos, 0, edgeZ).project(mainCamera)
      const xn = clamp(v.x, -0.9, 0.9)
      const yn = clamp(v.y, -0.3, 0.9)
      const m = camera.projectionMatrix.elements
      m[9] = (m[5] * -EYE) / REF - yn
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()

      const a = anchorAt(pos, focus)
      const k = 1 - Math.exp(-dt * (reduceMotion ? 30 : 2.2))
      for (const c of Object.values(cities)) {
        const on = a?.city === c.key
        c.vis += ((on ? 1 : 0) - c.vis) * (1 - Math.exp(-dt * (reduceMotion ? 30 : 2.4)))
        if (c.vis < 0.003) { c.vis = 0; c.fresh = true }
        c.group.visible = c.vis > 0
        if (!c.group.visible) continue
        c.group.position.y = -RISE * (1 - c.vis) ** 2
        c.lineMat.opacity = c.fillMat.opacity = c.vis
        if (on) {
          // the anchor under the playhead, drifting off at parallax as you move on
          const dist = c.def.dist + a.spec.depth
          const lim = 60 * (c.def.dist / REF)
          const raw = (pos - a.d) * DRIFT * (c.def.dist / REF)
          const goal = ((xn + (a.shift || 0)) * dist) / m[0] - a.spec.x - lim * Math.tanh(raw / lim)
          c.ox = c.fresh ? goal : c.ox + (goal - c.ox) * k
          c.fresh = false
        }
        c.group.position.x = c.ox
        for (const o of c.offices) {
          const lit = on && a.spec === o.spec ? 1 : 0
          o.lit += (lit - o.lit) * (1 - Math.exp(-dt * 3))
          const pulse = reduceMotion ? 1 : 0.85 + 0.15 * Math.sin(now / 320)
          o.mat.color.copy(o.base).lerp(AMBER, o.lit).multiplyScalar(o.lit > 0.5 ? pulse : 1)
          o.mat.opacity = o.ofill.opacity = c.vis
          o.ofill.color.setRGB(0.012 + 0.07 * o.lit, 0.043 + 0.03 * o.lit, 0.02)
          o.beacon.material.opacity = o.lit * c.vis
          o.label.material.opacity = o.lit * c.vis
          o.beacon.visible = o.label.visible = o.lit > 0.01
        }
        for (const pk of c.peaks) {
          // lit (in the summit colour) from the day it was climbed; brighter
          // with its name over it while that climb is in focus
          const climbed = pk.climbs.some((e) => pos >= e.d - 0.6) // from its stop on
          const inFocus = on && a.spec === pk.spec
          pk.up += ((climbed ? 1 : 0) - pk.up) * (1 - Math.exp(-dt * 2.5))
          pk.lit += ((inFocus ? 1 : 0) - pk.lit) * (1 - Math.exp(-dt * 3))
          const pulse = reduceMotion ? 1 : 0.88 + 0.12 * Math.sin(now / 360)
          pk.mat.color.copy(pk.base).lerp(SNOW, pk.up * (0.55 + 0.45 * pk.lit)).multiplyScalar(pk.lit > 0.5 ? pulse : 1)
          pk.mat.opacity = c.vis
          pk.flagLines.material.opacity = pk.up * c.vis
          pk.label.material.opacity = pk.lit * c.vis
          pk.flagLines.visible = pk.up > 0.01
          pk.label.visible = pk.lit > 0.01
        }
      }
      stars.position.x = -pos * 0.4
    },
  }
}
