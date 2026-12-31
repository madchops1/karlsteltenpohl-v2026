// ASCII transition, shared by the popup ads and the media window: a canvas laid
// over `el`, one glyph cell at a time. Each cell gets a threshold (a diagonal
// sweep plus noise), so the element decodes in, or with `out` gets eaten, in
// ragged bands: bright glyphs (katakana, kanji, blocks) on the moving front, dim
// noise behind it on the element's panel color, nothing where it is clear.
//
// Colors come from the element's CSS custom properties --neon, --neon2 and
// --panel (falling back to the terminal greens). The canvas carries the class
// `ascii-wipe`; the element needs position (fixed/absolute/relative) and
// overflow: hidden. Resolves at the end; with `out` the canvas is left covering
// the element, for the caller to remove with it.
const FRONT_GLYPHS = '█▓▒░#@%&ｱｶｻﾀﾅﾊﾏﾔﾗﾜ電脳夢光ЖΣΩ¥₿'
const NOISE_GLYPHS = '.:-=+*<>/\\|01ｦｧｨｩｪｫｬｭｮｯｰｲｳｴｵｷｸｹｺｼｽｾｿﾁﾂﾃﾄﾆﾇﾈﾉλπΔ∑≡ж¤'
export function asciiWipe(el, out, ms) {
  return new Promise((resolve) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return resolve()
    const cs = getComputedStyle(el)
    const neon = cs.getPropertyValue('--neon').trim() || '#33ff33'
    const neon2 = cs.getPropertyValue('--neon2').trim() || '#9dff9d'
    const panel = cs.getPropertyValue('--panel').trim() || '#060a06'
    const w = el.offsetWidth // layout size: offset* ignores the tilt/scale transform
    const h = el.offsetHeight
    const cw = 7
    const ch = 12
    const cols = Math.ceil(w / cw)
    const rows = Math.ceil(h / ch)
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const cv = document.createElement('canvas')
    cv.className = 'ascii-wipe'
    cv.width = cols * cw * dpr
    cv.height = rows * ch * dpr
    el.appendChild(cv)
    const ctx = cv.getContext('2d')
    ctx.scale(dpr, dpr)
    ctx.font = `700 11px "JetBrains Mono", monospace`
    ctx.textBaseline = 'top'
    const th = new Float32Array(cols * rows)
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        th[r * cols + c] = 0.55 * ((r / rows) * 0.65 + (c / cols) * 0.35) + 0.45 * Math.random()
      }
    }
    const pick = (set) => set[(Math.random() * set.length) | 0]
    const BAND = 0.09
    const t0 = performance.now()
    const frame = (now) => {
      if (!el.isConnected) return resolve()
      // overshoot past 1 so the band clears every cell before the end
      const p = (Math.min(1, (now - t0) / ms)) * (1 + BAND * 2) - BAND
      ctx.clearRect(0, 0, cols * cw, rows * ch)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const d = out ? p - th[r * cols + c] : th[r * cols + c] - p // > 0: covered
          if (d < -BAND) continue
          const x = c * cw
          const y = r * ch
          if (d > 0) {
            ctx.fillStyle = panel
            ctx.fillRect(x, y, cw, ch)
          }
          if (Math.abs(d) <= BAND) {
            ctx.fillStyle = Math.random() < 0.25 ? '#fff' : Math.random() < 0.5 ? neon : neon2
            ctx.fillText(pick(FRONT_GLYPHS), x, y, cw) // maxWidth squeezes wide kanji into a cell
          } else if (d > 0 && Math.random() < 0.55) {
            ctx.globalAlpha = 0.35 + Math.random() * 0.4
            ctx.fillStyle = Math.random() < 0.5 ? neon : neon2
            ctx.fillText(pick(NOISE_GLYPHS), x, y, cw)
            ctx.globalAlpha = 1
          }
        }
      }
      if (now - t0 < ms) return requestAnimationFrame(frame)
      if (!out) cv.remove()
      resolve()
    }
    requestAnimationFrame(frame)
  })
}
