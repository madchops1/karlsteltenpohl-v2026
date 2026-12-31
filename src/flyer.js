// Bonus mode (the "flyer" tab, or the Konami code ↑↓↑↓←→←→ B A ⏎): the
// Minesweeper canvas becomes a hovercraft run along an endless, randomly
// generated roller coaster drawn as green wireframe (the terminal's own
// phosphor palette), floating in the dark: banked turns,
// S-bends, hills and dips, barrel rolls and full vertical loops. The camera
// rides the track behind you, so it climbs, banks and goes upside down with it.
//
// ← → steer (A D). Steering gets quicker as you go faster. ↑ ↓ (W S) push the
// ship ahead of the camera or pull it back, and also boost or brake: the
// cruise speed is ±25% while you hold them, so the world visibly speeds up and
// slows down rather than only sliding past. Cruise speed climbs steadily the
// longer you last. Hit an obstacle and it's game over (ENTER to fly again); ESC exits.
// On touch: hold left / right of the ship to steer, top of the screen to boost,
// bottom to brake; tap EXIT to leave.
//
// The track, obstacles and ship live in one 3D world drawn through a single
// perspective camera onto the same 2D canvas the background already owns.
// No WebGL, no second context.

// the site's phosphor greens (see --accent / --fg / --dim in terminal.css)
const ACCENT = '#33ff33', FG = '#c8ffc8', DIM = '#5a8a5a'
const PAL = [ACCENT, '#7dff7d', '#1fd655', '#b8ffb8', '#5aff9e']
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)
const MONO = "'JetBrains Mono', ui-monospace, monospace"

// --- tiny vector kit (plain {x,y,z} objects) ---
const V = (x, y, z) => ({ x, y, z })
const add = (a, b) => V(a.x + b.x, a.y + b.y, a.z + b.z)
const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z)
const scl = (a, k) => V(a.x * k, a.y * k, a.z * k)
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
const norm = (a) => scl(a, 1 / (Math.hypot(a.x, a.y, a.z) || 1))
const mix = (a, b, t) => V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t)


export function createFlyer({ ctx, view, onExit }) {
  const SEG = 20 // track sample spacing (world units)
  const HALF = 170 // track half-width
  const NL = 6 // lanes (wireframe divisions across the track)
  const LW = (HALF * 2) / NL
  const DRAW = 2600 // how far ahead of the camera the track is drawn
  const SPAWN = 1500 // obstacles appear this far ahead of the ship
  const FOCAL = 620
  const NEAR = 6
  const CAMH = 62 // camera height above the track
  const LEADMIN = 110, LEADMAX = 300 // ship's distance ahead of the camera (↑ ↓)
  const DEPTHSPD = 150 // how fast ↑ ↓ move the ship ahead / back
  const BOOST = 0.25 // ↑ ↓ change the cruise speed by up to this fraction
  const HOVER = 7 // ship altitude above the track
  const GHOVER = 1.5 // obstacles sit just above the track
  const SHIP_HALFW = 9
  const ACCEL = 15 // lateral ease-in/out rate

  const keys = new Set()
  let W = 0, H = 0, cx = 0, cy = 0
  let objs = [], stars = [], dust = []
  let x, vx, roll, lead, dist, cruise, speed, throttle, spawnT, elapsed, score, dead
  let lastT = 0, frameNow = 0, running = false
  let touch = null // { id, x, y } while a finger / mouse button is held
  let shipSX = 0 // ship's last screen x (touch steering is relative to it)
  const exitBtn = { x: 0, y: 44, w: 92, h: 24 }

  // ===================== the track =====================
  // samples[i] is the track at distance (base + i) * SEG: position P and its
  // (banked) frame T forward · U up · R right.
  let samples = [], base = 0, gen = null

  function genReset() {
    samples = []
    base = 0
    gen = { P: V(0, 0, 0), T: V(0, 0, 1), U: V(0, 1, 0), R: V(1, 0, 0), bank0: 0, q: [], last: 'loop' }
    for (let i = 0; i < 45; i++) gen.q.push({}) // a calm straight to start on
    stepGen({})
  }
  // smooth bump profile over n steps, summing to 1
  const bump = (i, n) => (Math.sin((Math.PI * (i + 0.5)) / n) * Math.PI) / (2 * n)
  const rnd = (a, b) => a + Math.random() * (b - a)
  const sgn = () => (Math.random() < 0.5 ? -1 : 1)
  function turn(n, A, out) {
    for (let i = 0; i < n; i++) {
      out.push({ yaw: A * bump(i, n), bank: Math.sign(A) * Math.min(0.75, Math.abs(A) * 0.42) * Math.sin((Math.PI * (i + 0.5)) / n) })
    }
  }
  function queueFeature() {
    const q = gen.q
    let r = Math.random()
    // never two loops / rolls back to back, and level out between tricks
    if ((gen.last === 'loop' || gen.last === 'roll') && r > 0.72) r = Math.random() * 0.72
    if (r < 0.12) {
      gen.last = 'straight'
      for (let i = 0, n = rnd(8, 20) | 0; i < n; i++) q.push({})
    } else if (r < 0.36) {
      gen.last = 'turn'
      turn(rnd(26, 50) | 0, sgn() * rnd(0.5, 2.4), q)
    } else if (r < 0.48) {
      gen.last = 'sbend'
      const s = sgn(), A = rnd(0.6, 1.2)
      turn(rnd(22, 34) | 0, s * A, q)
      turn(rnd(22, 34) | 0, -s * A, q)
    } else if (r < 0.72) {
      gen.last = 'hill'
      // pitch up and back to level (a climb) or down and back (a drop); keep
      // the coaster's height loosely bounded
      const h = gen.P.y
      const dir = h > 500 ? -1 : h < -500 ? 1 : sgn()
      const n = rnd(30, 52) | 0, P = dir * rnd(0.3, 0.6)
      for (let i = 0; i < n; i++) q.push({ pitch: P * (Math.PI / n) * Math.sin((2 * Math.PI * (i + 0.5)) / n) })
    } else if (r < 0.86) {
      gen.last = 'loop'
      // a full vertical loop, shifted sideways as it goes round so the exit
      // clears the entry
      const n = rnd(74, 96) | 0, S = sgn() * (HALF * 2 + 70)
      for (let i = 0; i < 6; i++) q.push({})
      for (let i = 0; i < n; i++) q.push({ pitch: 2 * Math.PI * bump(i, n), shift: S * bump(i, n) })
      for (let i = 0; i < 8; i++) q.push({})
    } else {
      gen.last = 'roll'
      // barrel roll: the track twists a full turn around its own axis
      const n = rnd(40, 60) | 0, S = sgn() * 2 * Math.PI
      let acc = 0
      for (let i = 0; i < n; i++) { acc += S * bump(i, n); q.push({ bank: acc - (i === n - 1 ? S : 0), roll: i === n - 1 ? S : 0 }) }
    }
  }
  function stepGen(d) {
    const g = gen
    if (d.pitch) {
      const c = Math.cos(d.pitch), s = Math.sin(d.pitch)
      const T = g.T, U = g.U
      g.T = add(scl(T, c), scl(U, s))
      g.U = sub(scl(U, c), scl(T, s))
    }
    if (d.yaw) {
      const c = Math.cos(d.yaw), s = Math.sin(d.yaw)
      const T = g.T, R = g.R
      g.T = add(scl(T, c), scl(R, s))
      g.R = sub(scl(R, c), scl(T, s))
    }
    g.T = norm(g.T)
    g.R = norm(cross(g.U, g.T))
    g.U = cross(g.T, g.R)
    // a finished barrel roll folds its full turn into the running bank offset,
    // so the next sample's bank carries on from it instead of unwinding
    if (d.roll) g.bank0 += d.roll
    const b = g.bank0 + (d.bank || 0)
    const c = Math.cos(b), s = Math.sin(b)
    samples.push({ P: g.P, T: g.T, U: add(scl(g.U, c), scl(g.R, s)), R: sub(scl(g.R, c), scl(g.U, s)) })
    g.P = add(add(g.P, scl(g.T, SEG)), scl(g.R, d.shift || 0))
  }
  function ensureTrack(upTo) {
    while ((base + samples.length - 1) * SEG < upTo) {
      if (!gen.q.length) queueFeature()
      stepGen(gen.q.shift())
    }
  }
  function trimTrack(from) {
    const k = Math.floor(from / SEG) - base
    if (k > 0) { samples.splice(0, k); base += k }
  }
  // interpolated frame at distance d
  function frameAt(d) {
    const i = d / SEG - base
    const k = clamp(Math.floor(i), 0, samples.length - 2)
    const t = clamp(i - k, 0, 1)
    const a = samples[k], b = samples[k + 1]
    return { P: mix(a.P, b.P, t), T: norm(mix(a.T, b.T, t)), U: norm(mix(a.U, b.U, t)), R: norm(mix(a.R, b.R, t)) }
  }
  // a point in a frame's local coordinates: x right · y up · z forward
  const at = (f, lx, ly, lz = 0) => V(
    f.P.x + f.R.x * lx + f.U.x * ly + f.T.x * lz,
    f.P.y + f.R.y * lx + f.U.y * ly + f.T.y * lz,
    f.P.z + f.R.z * lx + f.U.z * ly + f.T.z * lz,
  )

  // ===================== the camera =====================
  let C = V(0, 0, 0), CF = V(0, 0, 1), CR = V(1, 0, 0), CU = V(0, 1, 0), foc = FOCAL
  function placeCamera() {
    const cf = frameAt(dist)
    C = at(cf, x * 0.35, CAMH)
    // aim along the ship's own heading, not further down the track: on a loop
    // or a hairpin the track ahead curls away, and the ship would slide off screen
    const tg = at(frameAt(dist + lead), x * 0.5, 22, 150)
    CF = norm(sub(tg, C))
    CR = norm(cross(cf.U, CF))
    CU = cross(CF, CR)
    foc = FOCAL * (1 - 0.14 * throttle) // a touch wider when boosting
  }
  function project(p) {
    const d = sub(p, C)
    const z = dot(d, CF)
    if (z < NEAR) return null
    const s = foc / z
    return { x: cx + dot(d, CR) * s, y: cy - dot(d, CU) * s, z, s }
  }

  // ===================== game state =====================
  function resize() {
    const v = view()
    W = v.w; H = v.h; cx = W / 2
    cy = H * 0.44
    exitBtn.x = cx - exitBtn.w / 2
  }
  function randDir() {
    const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u)
    return V(r * Math.cos(a), u, r * Math.sin(a))
  }
  function seedDust(p, ahead) {
    p.D = dist + (ahead ? rnd(60, 1400) : rnd(1100, 1500))
    p.lx = rnd(-520, 520)
    p.ly = rnd(-260, 340)
    p.c = PAL[(Math.random() * PAL.length) | 0]
    return p
  }
  function spawnObj() {
    const w = 10 + Math.random() * 12
    objs.push({
      D: dist + lead + SPAWN,
      X: (Math.random() * 2 - 1) * (HALF - w - 4),
      w,
      h: 12 + Math.random() * 36,
      yaw: Math.random() * 6,
      spin: (Math.random() * 2 - 1) * 1.1,
      pyramid: Math.random() < 0.4,
      color: PAL[(Math.random() * PAL.length) | 0],
    })
  }
  function reset(now) {
    genReset()
    objs = []
    stars = []
    for (let i = 0; i < 240; i++) stars.push({ d: randDir(), tw: 0.3 + Math.random() * 0.7, r: Math.random() < 0.1 ? 2 : 1.3 })
    x = 0; vx = 0; roll = 0
    lead = 160
    dist = 0
    cruise = 180
    speed = cruise
    throttle = 0
    spawnT = 1.4
    elapsed = 0
    score = 0
    dead = false
    ensureTrack(DRAW + 400)
    dust = []
    for (let i = 0; i < 70; i++) dust.push(seedDust({}, true))
    lastT = now
  }

  function input() {
    // the most recently pressed key on each axis wins, so rolling from one
    // direction straight onto the other reverses at once instead of stalling
    let dx = 0, dz = 0
    for (const k of keys) {
      if (k === 'l') dx = -1
      else if (k === 'r') dx = 1
      else if (k === 'u') dz = 1
      else dz = -1
    }
    if (touch) {
      if (touch.x < shipSX - 24) dx = -1
      else if (touch.x > shipSX + 24) dx = 1
      if (touch.y < H * 0.3) dz = 1
      else if (touch.y > H * 0.86) dz = -1
    }
    return { dx, dz }
  }

  function update(dt) {
    elapsed += dt
    const { dx, dz } = input()
    cruise = Math.min(1250, cruise + 22 * dt) // gets faster and faster
    // ↑ / ↓ ease the throttle so the speed change is felt, not snapped
    throttle += (dz - throttle) * Math.min(1, dt * 2.6)
    speed = cruise * (1 + BOOST * throttle)
    lead = clamp(lead + dz * DEPTHSPD * dt, LEADMIN, LEADMAX)
    dist += speed * dt
    score += speed * dt * 0.1
    const shipD = dist + lead

    // steering scales with forward speed: quicker the faster you're going
    const latMax = 150 + speed * 0.55
    vx += (dx * latMax - vx) * Math.min(1, dt * ACCEL)
    const lim = HALF - SHIP_HALFW - 3
    x += vx * dt
    if (x < -lim || x > lim) { x = clamp(x, -lim, lim); vx *= 0.3 }
    roll += (clamp(vx / latMax, -1, 1) * 0.5 - roll) * Math.min(1, dt * 13) // bank into turns

    ensureTrack(dist + DRAW + 400)
    trimTrack(dist - 3 * SEG)

    spawnT -= dt
    if (spawnT <= 0) {
      spawnObj()
      spawnT = Math.max(0.24, 0.8 - elapsed * 0.016)
      if (elapsed > 12 && Math.random() < 0.35) spawnObj()
    }

    for (const o of objs) {
      o.yaw += o.spin * dt
      if (!o.passed && o.D < shipD - o.w - 12) { o.passed = true; score += 4 }
      if (!o.passed && Math.abs(o.D - shipD) < o.w + 10 && Math.abs(o.X - x) < o.w + SHIP_HALFW) dead = true
    }
    objs = objs.filter((o) => o.D > dist + 8)
    for (const p of dust) if (p.D < dist + 10) seedDust(p, false)
  }

  // ===================== drawing =====================
  function drawSky() {
    const sky = ctx.createLinearGradient(0, 0, 0, H)
    sky.addColorStop(0, '#030603')
    sky.addColorStop(0.6, '#081008')
    sky.addColorStop(1, '#0c180c')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, W, H)
    // stars are directions, not points: they turn with the camera but never
    // drift, so loops and turns read against them
    ctx.fillStyle = FG
    for (const s of stars) {
      const z = dot(s.d, CF)
      if (z <= 0.05) continue
      const sx = cx + (dot(s.d, CR) / z) * foc, sy = cy - (dot(s.d, CU) / z) * foc
      if (sx < 0 || sx > W || sy < 0 || sy > H) continue
      ctx.globalAlpha = s.tw * 0.9
      ctx.fillRect(sx, sy, s.r, s.r)
    }
    ctx.globalAlpha = 1
    // a wireframe sun hangs in a fixed direction far away
    const SUN = norm(V(0.15, 0.22, 1))
    const z = dot(SUN, CF)
    if (z > 0.08) {
      const sx = cx + (dot(SUN, CR) / z) * foc, sy = cy - (dot(SUN, CU) / z) * foc
      const R = Math.min(W, H) * 0.16
      if (sx > -R && sx < W + R && sy > -R && sy < H + R) {
        ctx.save()
        ctx.translate(sx, sy)
        // keep its stripes level with the world's horizon as the camera rolls
        ctx.rotate(Math.atan2(CR.y, CU.y))
        ctx.fillStyle = '#061206'
        ctx.strokeStyle = ACCENT
        ctx.shadowColor = ACCENT
        ctx.shadowBlur = 24
        ctx.lineWidth = 2
        ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill(); ctx.stroke()
        ctx.shadowBlur = 0
        ctx.lineWidth = 1
        ctx.globalAlpha = 0.55
        ctx.beginPath()
        // latitude lines, tightening toward the bottom like scanlines
        for (let i = -5; i <= 5; i++) {
          const yy = (R * i) / 6
          const half = Math.sqrt(Math.max(0, R * R - yy * yy))
          ctx.moveTo(-half, yy); ctx.lineTo(half, yy)
        }
        // meridians
        for (let i = 1; i < 6; i++) {
          const rx = R * Math.cos((Math.PI * i) / 6)
          ctx.ellipse(0, 0, Math.abs(rx), R, 0, 0, 7)
        }
        ctx.stroke()
        ctx.globalAlpha = 1
        ctx.restore()
      }
    }
  }
  function drawDust() {
    const f0 = frameAt(dist)
    const back = scl(f0.T, -Math.min(60, speed * 0.05)) // motion streak length
    ctx.lineWidth = 1.2
    for (const p of dust) {
      const w = at(frameAt(p.D), p.lx, p.ly)
      const a = project(w), b = project(add(w, back))
      if (!a || !b) continue
      ctx.globalAlpha = clamp(1 - (p.D - dist) / 1500, 0, 1) * 0.6
      ctx.strokeStyle = p.c
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
    }
    ctx.globalAlpha = 1
  }

  // project every lane boundary of every visible sample once per frame
  function sampleEdges(s) {
    const out = new Array(NL + 1)
    for (let j = 0; j <= NL; j++) {
      const lx = -HALF + j * LW
      out[j] = project(V(s.P.x + s.R.x * lx, s.P.y + s.R.y * lx, s.P.z + s.R.z * lx))
    }
    return out
  }
  function drawSegment(it) {
    const { a, ea, eb, idx, fog } = it
    // seen from beneath (the far side of a loop, a drop below you)?
    const under = dot(sub(C, a.P), a.U) < 0
    const l0 = ea[0], r0 = ea[NL], l1 = eb[0], r1 = eb[NL]
    ctx.globalAlpha = fog
    // a dark opaque deck, so nearer track hides what is behind it…
    if (l0 && r0 && l1 && r1) {
      ctx.fillStyle = under ? '#020502' : '#041004'
      ctx.strokeStyle = ctx.fillStyle // same-color stroke hides antialias seams
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(l0.x, l0.y); ctx.lineTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y); ctx.lineTo(l1.x, l1.y)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }
    // …and the wireframe on top: lane lines along it, a cross-tie per sample
    // (every fourth one brighter, so the rush of ties reads as speed)
    const w = clamp((l0 ? l0.s : 0.3) * 1.4, 0.6, 2.5)
    ctx.lineWidth = w
    ctx.strokeStyle = under ? '#1d4a1d' : DIM
    ctx.beginPath()
    for (let j = 1; j < NL; j++) {
      if (!ea[j] || !eb[j]) continue
      ctx.moveTo(ea[j].x, ea[j].y); ctx.lineTo(eb[j].x, eb[j].y)
    }
    ctx.stroke()
    const major = idx % 4 === 0
    if (l0 && r0) {
      ctx.strokeStyle = under ? '#1d4a1d' : major ? ACCENT : '#2c6b2c'
      ctx.lineWidth = major ? w * 1.3 : w
      ctx.beginPath(); ctx.moveTo(l0.x, l0.y); ctx.lineTo(r0.x, r0.y); ctx.stroke()
    }
    // bright rails along both edges
    ctx.lineWidth = clamp((l0 ? l0.s : 0.3) * 2.4, 1, 4)
    ctx.strokeStyle = under ? '#2c6b2c' : ACCENT
    ctx.beginPath()
    if (l0 && l1) { ctx.moveTo(l0.x, l0.y); ctx.lineTo(l1.x, l1.y) }
    if (r0 && r1) { ctx.moveTo(r0.x, r0.y); ctx.lineTo(r1.x, r1.y) }
    ctx.stroke()
  }

  function objVerts(o) {
    const f = frameAt(o.D)
    const cs = Math.cos(o.yaw), sn = Math.sin(o.yaw)
    const corners = [[-o.w, -o.w], [o.w, -o.w], [o.w, o.w], [-o.w, o.w]].map(([lx, lz]) => [o.X + lx * cs - lz * sn, lx * sn + lz * cs])
    const bottom = corners.map(([lx, lz]) => project(at(f, lx, GHOVER, lz)))
    if (o.pyramid) return { bottom, apex: project(at(f, o.X, GHOVER + o.h, 0)) }
    return { bottom, top: corners.map(([lx, lz]) => project(at(f, lx, GHOVER + o.h, lz))) }
  }
  const faceDepth = (f) => {
    let z = 0
    for (const p of f) z += p.z
    return z / f.length
  }
  // dark opaque tint of a neon hex — solid enough that nothing shows through
  function shade(hex) {
    const n = parseInt(hex.slice(1), 16)
    const k = 0.2
    return `rgb(${(((n >> 16) & 255) * k) | 0},${(((n >> 8) & 255) * k) | 0},${((n & 255) * k) | 0})`
  }
  function drawObj(o) {
    // fade in on the horizon and out as it slides past the camera
    const a = Math.min(1, (dist + lead + SPAWN - o.D) / 500) * clamp((o.D - dist - 10) / 40, 0, 1)
    if (a <= 0) return
    const v = objVerts(o)
    const b = v.bottom
    if (b.some((p) => !p) || (o.pyramid ? !v.apex : v.top.some((p) => !p))) return
    const faces = o.pyramid
      ? [b, [b[0], b[1], v.apex], [b[1], b[2], v.apex], [b[2], b[3], v.apex], [b[3], b[0], v.apex]]
      : [
          b,
          v.top,
          [b[0], b[1], v.top[1], v.top[0]],
          [b[1], b[2], v.top[2], v.top[1]],
          [b[2], b[3], v.top[3], v.top[2]],
          [b[3], b[0], v.top[0], v.top[3]],
        ]
    faces.sort((f1, f2) => faceDepth(f2) - faceDepth(f1))
    ctx.save()
    ctx.globalAlpha = a
    ctx.lineJoin = 'round'
    ctx.strokeStyle = o.color
    ctx.shadowColor = o.color
    ctx.lineWidth = clamp(b[0].s * 0.9, 1, 3)
    const fill = shade(o.color)
    for (const f of faces) {
      ctx.beginPath()
      ctx.moveTo(f[0].x, f[0].y)
      for (let i = 1; i < f.length; i++) ctx.lineTo(f[i].x, f[i].y)
      ctx.closePath()
      ctx.shadowBlur = 0
      ctx.fillStyle = fill
      ctx.fill()
      ctx.shadowBlur = 10
      ctx.stroke()
    }
    ctx.restore()
  }
  function drawShip() {
    const f = frameAt(dist + lead)
    // local model: x right · y up · z forward (nose toward the horizon)
    const M = [
      [0, 1.4, 11], // nose
      [-9, 0, -7], // left wing
      [9, 0, -7], // right wing
      [0, 0.7, -4], // tail
      [0, 6.5, -4], // fin
    ]
    const cr = Math.cos(roll), sr = Math.sin(roll)
    const p = M.map(([mx, my, mz]) => project(at(f, x + mx * cr - my * sr, HOVER + mx * sr + my * cr, mz)))
    if (p.some((q) => !q)) return
    shipSX = p[3].x
    // shadow on the track surface
    const sh = [[-9, -7], [9, -7], [0, 11]].map(([lx, lz]) => project(at(f, x + lx, 0.4, lz)))
    if (sh.every(Boolean)) {
      ctx.globalAlpha = 0.45
      ctx.fillStyle = '#000'
      ctx.beginPath(); ctx.moveTo(sh[0].x, sh[0].y); ctx.lineTo(sh[1].x, sh[1].y); ctx.lineTo(sh[2].x, sh[2].y); ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.save()
    ctx.shadowColor = ACCENT
    ctx.shadowBlur = 16
    ctx.fillStyle = 'rgba(4,22,4,0.9)'
    ctx.beginPath()
    ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[1].x, p[1].y); ctx.lineTo(p[3].x, p[3].y)
    ctx.lineTo(p[2].x, p[2].y); ctx.closePath(); ctx.fill()
    ctx.strokeStyle = FG
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[1].x, p[1].y)
    ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[2].x, p[2].y)
    ctx.moveTo(p[1].x, p[1].y); ctx.lineTo(p[3].x, p[3].y)
    ctx.moveTo(p[2].x, p[2].y); ctx.lineTo(p[3].x, p[3].y)
    ctx.moveTo(p[0].x, p[0].y); ctx.lineTo(p[3].x, p[3].y)
    ctx.moveTo(p[3].x, p[3].y); ctx.lineTo(p[4].x, p[4].y)
    ctx.stroke()
    // engine glow at the tail: flares when boosting
    ctx.fillStyle = '#eaffea'
    ctx.shadowColor = ACCENT
    ctx.shadowBlur = 16 + 14 * Math.max(0, throttle)
    ctx.beginPath(); ctx.arc(p[3].x, p[3].y, 2.3 + 2.2 * Math.max(0, throttle), 0, 7); ctx.fill()
    ctx.restore()
  }
  function drawHud() {
    ctx.save()
    ctx.textBaseline = 'top'
    ctx.shadowBlur = 8
    ctx.font = `700 16px ${MONO}`
    ctx.textAlign = 'left'
    ctx.fillStyle = ACCENT; ctx.shadowColor = ACCENT
    ctx.fillText('SCORE ' + String(Math.floor(score)).padStart(5, '0'), 18, 16)
    ctx.textAlign = 'right'
    ctx.fillStyle = throttle > 0.2 ? '#eaffea' : throttle < -0.2 ? DIM : FG
    ctx.shadowColor = ctx.fillStyle
    ctx.fillText('SPD ' + Math.floor(speed), W - 18, 16)
    ctx.textAlign = 'center'
    ctx.shadowBlur = 0
    ctx.globalAlpha = 0.7
    ctx.font = `700 11px ${MONO}`
    ctx.fillStyle = FG
    ctx.fillText('← → STEER   ↑ BOOST   ↓ BRAKE', cx, 20)
    // EXIT button (clickable / tappable; ESC does the same)
    ctx.globalAlpha = 0.85
    ctx.strokeStyle = DIM
    ctx.lineWidth = 1
    ctx.strokeRect(exitBtn.x + 0.5, exitBtn.y + 0.5, exitBtn.w, exitBtn.h)
    ctx.textBaseline = 'middle'
    ctx.fillText('✕ EXIT  ESC', cx, exitBtn.y + exitBtn.h / 2 + 1)
    ctx.restore()
  }
  function drawOver() {
    ctx.save()
    ctx.fillStyle = 'rgba(2,8,2,0.6)'
    ctx.fillRect(0, 0, W, H)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.shadowBlur = 18
    ctx.fillStyle = ACCENT; ctx.shadowColor = ACCENT
    ctx.font = `700 46px ${MONO}`
    ctx.fillText('GAME OVER', cx, H * 0.4 - 26)
    ctx.fillStyle = FG; ctx.shadowColor = ACCENT
    ctx.font = `700 20px ${MONO}`
    ctx.fillText('SCORE ' + Math.floor(score), cx, H * 0.4 + 16)
    ctx.shadowBlur = 0
    ctx.fillStyle = DIM
    ctx.font = `700 13px ${MONO}`
    ctx.fillText('ENTER / TAP  —  FLY AGAIN        ESC  —  EXIT', cx, H * 0.4 + 50)
    ctx.restore()
  }
  function draw() {
    placeCamera()
    drawSky()
    drawDust()
    // everything in the world goes into one list, painted far to near — the
    // track can pass in front of itself (loops), so sort by camera depth
    const items = []
    const k0 = Math.max(0, Math.floor(dist / SEG) - base)
    const kEnd = Math.min(samples.length - 1, Math.ceil((dist + DRAW) / SEG) - base)
    let prev = null
    for (let k = k0; k <= kEnd; k++) {
      const e = sampleEdges(samples[k])
      if (prev) {
        const a = samples[k - 1], b = samples[k]
        let z = 0, n = 0
        for (const p of [prev[0], prev[NL], e[0], e[NL]]) if (p) { z += p.z; n++ }
        if (n) {
          const ahead = (base + k) * SEG - dist
          const fog = Math.pow(clamp(1 - ahead / DRAW, 0, 1), 0.6)
          items.push({ z: z / n, seg: true, a, b, ea: prev, eb: e, idx: base + k, fog })
        }
      }
      prev = e
    }
    for (const o of objs) {
      const c = project(at(frameAt(o.D), o.X, GHOVER + o.h / 2))
      if (c) items.push({ z: c.z - o.w - 6, o })
    }
    const sc = project(at(frameAt(dist + lead), x, HOVER))
    if (sc) items.push({ z: sc.z - 14, ship: true })
    items.sort((p, q) => q.z - p.z)
    for (const it of items) {
      if (it.seg) drawSegment(it)
      else if (it.o) drawObj(it.o)
      else drawShip()
    }
    ctx.globalAlpha = 1
    drawHud()
    if (dead) drawOver()
  }

  // ===================== input =====================
  const DIR = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd', a: 'l', d: 'r', w: 'u', s: 'd' }
  function onKeyDown(e) {
    if (e.key === 'Escape') { e.preventDefault(); onExit(); return }
    if (dead) {
      if (e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) { e.preventDefault(); reset(frameNow || performance.now()) }
      return
    }
    const m = DIR[e.key] || DIR[e.key.toLowerCase()]
    if (m) { e.preventDefault(); keys.delete(m); keys.add(m) } // re-add so the newest press is last
  }
  function onKeyUp(e) {
    const m = DIR[e.key] || DIR[e.key.toLowerCase()]
    if (m) keys.delete(m)
  }
  const pt = (e) => {
    const r = ctx.canvas.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function onPointerDown(e) {
    const p = pt(e)
    if (p.x >= exitBtn.x && p.x <= exitBtn.x + exitBtn.w && p.y >= exitBtn.y - 6 && p.y <= exitBtn.y + exitBtn.h + 6) {
      e.preventDefault(); onExit(); return
    }
    if (dead) { e.preventDefault(); reset(frameNow || performance.now()); return }
    touch = { id: e.pointerId, ...p }
  }
  function onPointerMove(e) {
    if (touch && e.pointerId === touch.id) Object.assign(touch, pt(e))
  }
  function onPointerUp(e) {
    if (touch && e.pointerId === touch.id) touch = null
  }
  const listen = (on) => {
    const m = on ? 'addEventListener' : 'removeEventListener'
    window[m]('keydown', onKeyDown, true)
    window[m]('keyup', onKeyUp, true)
    ctx.canvas[m]('pointerdown', onPointerDown)
    window[m]('pointermove', onPointerMove)
    window[m]('pointerup', onPointerUp)
    window[m]('pointercancel', onPointerUp)
  }

  return {
    resize,
    start(now) {
      resize()
      reset(now)
      running = true
      ctx.canvas.style.touchAction = 'none'
      listen(true)
    },
    stop() {
      running = false
      keys.clear()
      touch = null
      ctx.canvas.style.touchAction = ''
      listen(false)
    },
    frame(now) {
      if (!running) return
      frameNow = now
      let dt = (now - lastT) / 1000
      lastT = now
      if (dt > 0.05) dt = 0.05
      if (dt < 0) dt = 0
      if (!dead) update(dt)
      draw()
    },
  }
}
