// The about window: a small window of Karl's photo and a few lines about him,
// open on every fresh page load (not on in-site navigation), bottom-left, clear
// of the side window. Same chrome as the popup ads, but it stays until closed:
// no countdown. Unlike the ads it is content, not decoration, so `crt off` keeps
// it (just without the ASCII decode). [about] and [contact] run those commands.
import { withBase } from './router.js'
import { asciiWipe } from './asciiwipe.js'
import { makeDraggable } from './ads.js'

let win = null

export function showAboutPop() {
  if (win) return
  win = document.createElement('aside')
  win.className = 'ad ad--violet about-pop'
  win.setAttribute('aria-label', 'About Karl')
  win.innerHTML = `
    <div class="ad-bar">
      <span class="ad-dots">
        <button class="ad-close" type="button" aria-label="close about window"></button><i class="ad-min" aria-hidden="true"></i><i class="ad-max" aria-hidden="true"></i>
      </span>
      <span class="ad-bar-title">~/about</span>
    </div>
    <div class="ad-body">
      <div class="ap-photo"><img src="${withBase('/images/profile-sm.jpg')}" alt="Karl Steltenpohl" width="640" height="640" decoding="async"></div>
      <div class="ad-copy">
        <div class="ad-title">Karl Steltenpohl</div>
        <div class="ad-sub">director of engineering · vj · maker</div>
        <p class="ad-blurb">I’m the Director of Engineering at The Desire Company. I’ve spent 20 years building software, systems and teams.</p>
      </div>
      <div class="ad-actions">
        <button class="ad-btn" type="button" data-cmd="about">about</button>
        <button class="ad-btn" type="button" data-cmd="contact">contact</button>
      </div>
    </div>`
  document.body.appendChild(win)
  win.querySelector('.ad-close').addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })
  makeDraggable(win, win.querySelector('.ad-bar'))
  if (!document.documentElement.classList.contains('crt-off')) asciiWipe(win, false, 650)
}

function close() {
  const el = win
  if (!el || el._closing) return
  el._closing = true
  el.style.pointerEvents = 'none'
  const done = () => el.remove()
  if (document.documentElement.classList.contains('crt-off')) return done()
  asciiWipe(el, true, 420).then(() => {
    el.classList.add('closing') // CRT collapse (ads.css)
    el.addEventListener('animationend', done, { once: true })
    setTimeout(done, 400)
  })
}
