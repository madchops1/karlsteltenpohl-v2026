// Live 3D ASCII masthead. The block-letter banner in index.html is parsed back
// into a bitmap; every █ becomes a voxel in a small three.js scene. Each frame
// the scene renders into a tiny offscreen target that is read back and drawn
// as a grid of glyphs on a canvas: the glyph says what the surface is (dense
// marks on the front faces, light ones on the extruded sides, / \ | - _ along
// the silhouette) and its shade of phosphor green says how lit it is.
//
// The static banner stays in the page (hidden while this runs) and comes back
// whenever this stops: no WebGL, reduced motion, `crt off`, the masthead
// scrolled out of view, the tab hidden, the 3D timeline full screen.
// three is shared with the glitch/timeline chunks and loaded on first use.

let THREE = null
let live = null

const GLYPH_PX = 8 // live glyph font size, CSS px (shrinks on narrow screens)
const LINE = 1.1 // glyph cell height, in font sizes
const SS = 2 // render samples per glyph, per axis (averaged down)
const FPS = 30
const VOXEL_DEPTH = 3.2 // in banner-cell widths (a cell is 1 wide, 2 tall)
// glyph tiers, dark → bright. Each tier mixes ASCII with half-width katakana,
// kanji, Greek, Cyrillic and symbols of about the same ink, so the faces read as
// lit surfaces that shimmer like digital rain (wide kanji are squeezed to fit).
const FRONT = ['+*ｷｼﾂ≡', '#%ﾎﾀﾈﾓΣ¥', '%&@ﾑﾒﾜЖΩ', '@@@%電夢光']
const SIDE = ['.･ﾞ\'', ':ｰｨｬ', '-=ﾆﾍλ', '+ﾉﾂｿπ']
const EDGES = '|\\-_/'
const KANA = 'ｱｶｻﾀﾅﾊﾏﾔﾗﾜｦﾝ電脳01'
const INTRO_S = 1.6 // the decode scan's run time
// After the intro the logo runs a loop of character acts, CYCLE_S long:
//   rain  — digital rain falls through the letters, re-inking what it passes
//   flip  — a split-flap wave turns every block a full turn, left to right,
//           so the sides (and their lighter glyphs) roll across the word
//   slice — a short glitch: a few rows slip sideways and scramble
const CYCLE_S = 18
const ACT0_S = 3.2 // the first cycle starts this long after the intro begins
const RAIN = [1.5, 7.5] // act windows, seconds into the cycle
const FLIP = [9.5, 13.3]
const SLICE = [15.4, 16.1]
const TRAIL = 0.7 // a raindrop's tail, as a share of the box height
const SCAN_W = 0.12 // the scan front's width, as a share of the logo
const GLYPHS = [...new Set([...FRONT.join(''), ...SIDE.join(''), ...EDGES, ...KANA])].join('')
// a stable per-cell hash, so each glyph cell flips on its own slow clock
const hash = (c, r) => (((c * 73856093) ^ (r * 19349663)) >>> 0) % 997
const LEVELS = 12 // shades of green per glyph
// shade stops: deep green → the terminal accent → near white
const STOPS = [[8, 46, 12], [51, 255, 51], [225, 255, 220]]
const shade = (t) => {
  const x = Math.min(1, Math.max(0, t)) * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(x))
  const f = x - i
  return `rgb(${STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * f)).join(',')})`
}

const isOff = () => {
  const h = document.documentElement.classList
  return (
    h.contains('crt-off') ||
    h.contains('timeline-on') ||
    h.contains('term-min') ||
    document.hidden ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

// Loads and prepares everything right away (behind the boot screen), but holds
// the first frame until `when` resolves, so the logo materializes on cue. Resolves
// true once it is running, false if it can't (the caller shows the static banner).
export async function initBanner3D({ when = Promise.resolve() } = {}) {
  if (live) return true
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const home = document.querySelector('.mast-home')
  if (!home) return false
  if (!THREE) THREE = await import('three')

  let renderer
  try {
    renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power' })
  } catch {
    return false // no WebGL: the static banner simply stays
  }

  // the font has to be in before glyphs are baked into the atlas
  await document.fonts?.load(`700 ${GLYPH_PX}px "JetBrains Mono"`).catch(() => {})

  const out = document.createElement('canvas')
  out.className = 'banner-live'
  out.setAttribute('aria-hidden', 'true')
  home.appendChild(out)
  const ctx = out.getContext('2d')
  const atlas = document.createElement('canvas')
  const actx = atlas.getContext('2d')
  const GI = Object.fromEntries([...GLYPHS].map((g, i) => [g, i]))

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x000000)
  const camera = new THREE.PerspectiveCamera(26, 4, 1, 1000)
  // One pass, three channels the glyph picker reads separately:
  //   r = coverage (1 wherever a voxel is), g = light, b = 1 on front faces.
  // Outlines come from edges in r and b only, so lighting never draws lines.
  const key = { value: new THREE.Vector3(0.3, 0.5, 1).normalize() }
  const sweep = { value: new THREE.Vector3() }
  const sweepI = { value: 0 }
  const material = new THREE.ShaderMaterial({
    uniforms: { uKey: key, uSweep: sweep, uSweepI: sweepI },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vW;
      varying float vFront;
      void main() {
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(mat3(modelMatrix) * normal);
        vFront = step(0.5, normal.z);
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uKey;
      uniform vec3 uSweep;
      uniform float uSweepI;
      varying vec3 vN;
      varying vec3 vW;
      varying float vFront;
      void main() {
        vec3 n = normalize(vN);
        float l = 0.18 + 0.82 * max(dot(n, uKey), 0.0);
        vec3 toS = uSweep - vW;
        float d = length(toS);
        l += uSweepI * max(dot(n, toS / d), 0.0) * exp(-d * d / 260.0);
        gl_FragColor = vec4(1.0, clamp(l, 0.0, 1.0), vFront, 1.0);
      }`,
  })
  const geometry = new THREE.BoxGeometry(1, 2, VOXEL_DEPTH)
  const group = new THREE.Group()
  scene.add(group)

  const state = {
    source: null, // the static <pre> the voxels came from
    mesh: null,
    voxels: [], // { x, y } in world units, at rest
    bw: 0, bh: 0, // bitmap size in world units
    cols: 0, rows: 0,
    cw: 0, ch: 0, // glyph cell size, device px
    target: null,
    pixels: null,
    lum: null,
    cov: null,
    front: null,
    born: performance.now(),
    raf: 0,
    last: 0,
    visible: true,
    running: false,
    armed: false, // set once `when` resolves; nothing draws before that
  }

  const visibleSource = () =>
    [...home.querySelectorAll('pre.banner:not(.banner-live)')].find((p) => p.offsetParent !== null) || null

  function buildVoxels(pre) {
    const lines = pre.textContent.replace(/^\n/, '').split('\n')
    const w = Math.max(...lines.map((l) => [...l].length))
    const h = lines.length
    state.bw = w
    state.bh = h * 2
    state.voxels = []
    lines.forEach((line, r) => {
      ;[...line].forEach((ch, c) => {
        if (ch === '█') state.voxels.push({ x: c + 0.5 - w / 2, y: state.bh / 2 - (r * 2 + 1), c, r })
      })
    })
    if (state.mesh) {
      group.remove(state.mesh)
      state.mesh.dispose()
    }
    state.mesh = new THREE.InstancedMesh(geometry, material, state.voxels.length)
    state.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    group.add(state.mesh)
  }

  // Fill the masthead's logo box with a glyph grid; rebake the atlas on change.
  function layout() {
    const pre = visibleSource()
    if (!pre) return false
    if (pre !== state.source) {
      state.source = pre
      buildVoxels(pre)
    }
    const rect = home.getBoundingClientRect()
    if (rect.width < 20 || rect.height < 10) return false
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const fs = rect.width < 420 ? GLYPH_PX * 0.8 : GLYPH_PX
    actx.font = `700 ${fs * dpr}px "JetBrains Mono", monospace`
    const cw = Math.round(actx.measureText('M').width) || Math.round(fs * 0.6 * dpr)
    const ch = Math.round(fs * LINE * dpr)
    const cols = Math.max(8, Math.floor((rect.width * dpr) / cw))
    const rows = Math.max(4, Math.floor((rect.height * dpr) / ch))
    if (cols === state.cols && rows === state.rows && cw === state.cw && ch === state.ch && state.target) return true
    Object.assign(state, { cols, rows, cw, ch })
    out.width = cols * cw
    out.height = rows * ch
    out.style.width = out.width / dpr + 'px'
    out.style.height = out.height / dpr + 'px'

    // atlas: every glyph in every shade, one row per shade
    atlas.width = GLYPHS.length * cw
    atlas.height = LEVELS * ch
    actx.font = `700 ${fs * dpr}px "JetBrains Mono", monospace`
    actx.textAlign = 'center'
    actx.textBaseline = 'middle'
    for (let l = 0; l < LEVELS; l++) {
      actx.fillStyle = shade(l / (LEVELS - 1))
      for (let g = 0; g < GLYPHS.length; g++) actx.fillText(GLYPHS[g], g * cw + cw / 2, l * ch + ch / 2, cw)
    }

    state.target?.dispose()
    state.target = new THREE.WebGLRenderTarget(cols * SS, rows * SS, { depthBuffer: true })
    state.pixels = new Uint8Array(cols * SS * rows * SS * 4)
    state.lum = new Float32Array(cols * rows)
    state.cov = new Float32Array(cols * rows)
    state.front = new Float32Array(cols * rows)
    // frame the bitmap with a little room for the sway
    camera.aspect = (cols * cw) / (rows * ch)
    const fitW = state.bw / 0.95 / camera.aspect
    const fitH = state.bh / 0.9
    const halfH = Math.max(fitW, fitH) / 2
    camera.position.set(0, 0, halfH / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) + VOXEL_DEPTH)
    camera.updateProjectionMatrix()
    camera.lookAt(0, 0, 0)
    return true
  }

  const m4 = new THREE.Matrix4()
  const G = { x: 0, y: 0 } // last Sobel gradient
  const ease = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)

  // where the act loop is: seconds into the current cycle (-1 before the first)
  const cycleT = (t) => (t < ACT0_S ? -1 : (t - ACT0_S) % CYCLE_S)
  // 0 → 1 → 0 across an act's window, with soft edges
  const envelope = (ct, [a, b], edge = 0.7) =>
    ct < a || ct > b ? 0 : Math.min(1, (ct - a) / edge, (b - ct) / edge)

  function animate(now) {
    const t = (now - state.born) / 1000
    const intro = ease(t / 1.8) // 0 → 1 as the logo lifts off the page
    const ct = cycleT(t)

    // a slow, small idle sway: the logo turns on its own, never toward the mouse
    group.rotation.set(0.05 * Math.sin(t * 0.23) * intro, 0.1 * Math.sin(t * 0.29) * intro, 0)

    // lights: the key light circles slowly; a point light sweeps across the
    // letters every few seconds so the glyph ramp ripples over the faces
    const k = t * 0.4
    key.value.set(Math.sin(k) * 0.6, 0.45 + Math.cos(k * 0.7) * 0.25, 1).normalize()
    const period = 7
    const ph = (t % period) / period
    sweepI.value = ph < 0.45 ? 0.9 * Math.sin((ph / 0.45) * Math.PI) : 0
    sweep.value.set((ph / 0.45 - 0.5) * state.bw * 1.3, 0, 9)

    // the flip act: a front runs left → right; each block turns once as it passes
    const flipping = ct >= FLIP[0] && ct <= FLIP[1]
    const flipP = flipping ? (ct - FLIP[0]) / (FLIP[1] - FLIP[0]) : 0
    const FW = 0.28 // how much of the word is mid-turn at once
    const front = (t / 1.4) * (state.bw + 30) - state.bw / 2 - 15
    for (let i = 0; i < state.voxels.length; i++) {
      const v = state.voxels[i]
      let z = 0
      if (t < 2.2) {
        // boot: a wave pops each column forward
        const d = v.x - front
        z += 5 * Math.exp(-(d * d) / 40)
      }
      z += 0.35 * Math.sin(t * 2 + v.x * 0.18 + v.y * 0.1) * intro
      let turn = 0
      if (flipping) {
        // a little stagger by row so the wave leans, like cards falling
        const u = (v.x / state.bw + 0.5) * (1 - FW) + (v.y / state.bh) * 0.04
        const q = Math.min(1, Math.max(0, (flipP * (1 + FW) - u) / FW))
        turn = ease(q) * Math.PI * 2
        z += 2.2 * Math.sin(q * Math.PI)
      }
      if (turn) m4.makeRotationY(turn)
      else m4.identity()
      m4.setPosition(v.x, v.y, z)
      state.mesh.setMatrixAt(i, m4)
    }
    state.mesh.instanceMatrix.needsUpdate = true
  }

  // pick from the brightness tier; each cell re-rolls every ~0.6–2s, staggered
  const glyphAt = (tiers, L, c, r, t) => {
    const tier = tiers[Math.min(tiers.length - 1, Math.floor(L * tiers.length))]
    const h = hash(c, r)
    return tier[(h + Math.floor(t * (0.5 + (h % 7) * 0.2) + h)) % tier.length]
  }

  function draw(now) {
    const t = (now - state.born) / 1000
    const { cols, rows, pixels, lum, cov, front } = state
    renderer.setRenderTarget(state.target)
    renderer.render(scene, camera)
    renderer.readRenderTargetPixels(state.target, 0, 0, cols * SS, rows * SS, pixels)
    renderer.setRenderTarget(null)

    // average SS×SS samples into one glyph's coverage / light / front (flip y)
    const W = cols * SS
    const inv = 1 / (SS * SS * 255)
    for (let r = 0; r < rows; r++) {
      const sy = (rows - 1 - r) * SS
      for (let c = 0; c < cols; c++) {
        let cv = 0, li = 0, fr = 0
        for (let j = 0; j < SS; j++) {
          let o = ((sy + j) * W + c * SS) * 4
          for (let i = 0; i < SS; i++, o += 4) {
            cv += pixels[o]
            li += pixels[o + 1]
            fr += pixels[o + 2]
          }
        }
        const n = r * cols + c
        cov[n] = cv * inv
        lum[n] = li * inv
        front[n] = fr * inv
      }
    }

    // a Sobel kernel over one channel; x scaled because a glyph is ~0.6 as
    // wide as it is tall, so the angles come out right on screen
    const sobel = (ch, c, r) => {
      const at = (x, y) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : ch[y * cols + x])
      const a = at(c - 1, r - 1), b = at(c, r - 1), d = at(c + 1, r - 1)
      const e = at(c - 1, r), f = at(c + 1, r)
      const g = at(c - 1, r + 1), h = at(c, r + 1), k = at(c + 1, r + 1)
      G.x = (d + 2 * f + k - a - 2 * e - g) / 0.6
      G.y = g + 2 * h + k - a - 2 * b - d
      return Math.hypot(G.x, G.y)
    }
    const edgeChar = () => {
      let ang = Math.atan2(G.y, G.x) // y down
      if (ang < 0) ang += Math.PI
      const q = Math.round(ang / (Math.PI / 4)) % 4
      // gradient horizontal → the edge is vertical, and so on
      return q === 0 ? '|' : q === 2 ? (G.y > 0 ? '_' : '-') : q === 1 ? '\\' : '/'
    }

    const { cw, ch } = state
    ctx.clearRect(0, 0, out.width, out.height)
    const put = (g, level, c, r) => {
      const l = Math.min(LEVELS - 1, Math.max(0, Math.round(level * (LEVELS - 1))))
      ctx.drawImage(atlas, GI[g] * cw, l * ch, cw, ch, c * cw, r * ch, cw, ch)
    }
    // intro: the logo decodes in a left-to-right scan; cells ahead of the scan
    // are blank, cells on it flicker through bright katakana, then settle
    const scan = t < INTRO_S + 0.2 ? (t / INTRO_S) * (1 + SCAN_W * 2) - SCAN_W : 2
    const ct = cycleT(t)
    const rainI = envelope(ct, RAIN, 1)
    const sliceI = envelope(ct, SLICE, 0.08)
    const trail = Math.max(3, rows * TRAIL)
    const tick = Math.floor(t * 14) // how often a raindrop's glyphs re-roll
    // slice: a few bands of rows, re-picked every few frames, slip sideways
    const sliceTick = Math.floor(t * 9)
    const shiftOf = (r) => {
      if (!sliceI) return 0
      const h = hash(Math.floor(r / 3), sliceTick)
      return h % 3 ? 0 : ((h % 2 ? 1 : -1) * (3 + (h % 9)) * sliceI) | 0
    }
    for (let r = 0; r < rows; r++) {
      const shift = shiftOf(r)
      for (let c = 0; c < cols; c++) {
        const sc = c - shift
        if (sc < 0 || sc >= cols) continue
        const n = r * cols + sc
        // rain: one drop per column, each on its own speed and offset
        let drop = 0
        // (about half the columns carry a drop, so the word stays readable)
        if (rainI && hash(c, 5) % 9 < 4) {
          const hc = hash(c, 11)
          const speed = rows * (0.55 + (hc % 10) * 0.09) // rows per second
          const head = ((t * speed + hc * 3.1) % (rows + trail * 1.6)) - trail * 0.3
          const d = head - r
          if (d >= 0 && d < trail) drop = rainI * (1 - d / trail) * (d < 1 ? 1.25 : 1)
        }
        if (scan < 2) {
          const d = (c / cols) * 0.8 + (hash(c, r) / 997) * 0.2 - scan
          if (d > SCAN_W) continue
          if (d > 0) {
            if (cov[n] > 0.1 || hash(r, c) % 9 === 0) {
              put(KANA[(Math.random() * KANA.length) | 0], 0.6 + Math.random() * 0.4, c, r)
            }
            continue
          }
        }
        if (cov[n] < 0.25) {
          // the rain shows faintly in the gaps too, only near each drop's head
          if (drop > 0.5) put(KANA[hash(c, r + tick) % KANA.length], (drop - 0.5) * 0.5, c, r)
          continue
        }
        const L = lum[n]
        if (shift) {
          // a slipped row reads as noise
          put(GLYPHS[hash(c + tick, r) % GLYPHS.length], 0.3 + L * 0.7, c, r)
        } else if (drop > 0.3) {
          // a drop re-inks the letter as it passes: its head near white, then fading
          put(KANA[hash(c, r + tick) % KANA.length], Math.min(1, 0.4 + L * 0.35 + (drop - 0.3) * 0.8), c, r)
        } else if (sobel(cov, sc, r) > 2.2) {
          put(edgeChar(), 0.12 + L * 0.38, c, r)
        } else if (front[n] > 0.5) {
          // front faces: dense marks, bright
          put(glyphAt(FRONT, L, c, r, t), 0.4 + L * 0.6, c, r)
        } else {
          // extruded sides: light marks, falling off into the dark
          put(glyphAt(SIDE, L, c, r, t), 0.05 + L * 0.45, c, r)
        }
      }
    }
  }

  function frame(now) {
    state.raf = requestAnimationFrame(frame)
    if (now - state.last < 1000 / FPS - 2) return
    state.last = now
    animate(now)
    draw(now)
  }

  function start() {
    if (!state.armed || state.running || isOff() || !state.visible) return
    if (!layout()) return
    if (!state.started) {
      state.started = true
      state.born = performance.now() // the intro plays from the first visible frame
    }
    state.running = true
    home.classList.add('banner-3d')
    state.raf = requestAnimationFrame(frame)
  }
  function stop() {
    if (!state.running) return
    state.running = false
    cancelAnimationFrame(state.raf)
    home.classList.remove('banner-3d')
  }
  const sync = () => (isOff() || !state.visible ? stop() : start())

  new ResizeObserver(() => {
    if (state.running) layout()
  }).observe(home)
  window.addEventListener('resize', () => {
    if (state.running) layout()
    else sync()
  })
  new IntersectionObserver((entries) => {
    state.visible = entries[entries.length - 1].isIntersecting
    sync()
  }).observe(home)
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  document.addEventListener('visibilitychange', sync)

  live = { stop, start }
  await when
  state.armed = true
  start()
  return state.running
}
