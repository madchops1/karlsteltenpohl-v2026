// Pure DOM builders: projects.json entries → output fragments. The prerender
// template in scripts/prerender.mjs mirrors this markup — keep them in sync
// (scripts/verify.mjs asserts the shared class names/structure in the build) —
// except for media, which prints as references here (see renderFrame).
import { withBase } from './router.js'
import { splitTimeline } from './timeline-data.js'

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') node.textContent = v
    else node.setAttribute(k, v)
  }
  for (const c of children) node.append(c)
  return node
}

function block(children) {
  return el('div', { class: 'block' }, children)
}

export function renderHint(text) {
  const div = el('div', { class: 'hint' })
  div.innerHTML = text // trusted, static strings only
  return div
}

export function renderLs(projects) {
  const nav = el('nav', { class: 'ls', 'aria-label': 'projects' })
  nav.append(el('div', { class: 'ls-total', text: `total ${projects.length}` }))
  const head = el('div', { class: 'ls-head', 'aria-hidden': 'true' })
  head.append(
    el('span', { text: 'slug' }),
    el('span', { text: 'year' }),
    el('span', { text: 'title' })
  )
  nav.append(head)
  for (const p of projects) {
    const row = el('a', { class: 'ls-row', href: withBase(`/projects/${p.slug}`) })
    row.append(
      el('span', { class: 'ls-slug', text: p.slug }),
      el('span', { class: p.year ? 'ls-year' : 'ls-year ls-year-empty', text: p.year || '····' }),
      el('span', { class: 'ls-title', text: p.title })
    )
    nav.append(row)
  }
  return nav
}

// Media stays out of the terminal: each image or video prints as a one-line
// reference, and the media window (media.js) shows whichever one is in focus —
// scrolled to the middle of the terminal, hovered, or clicked. The prerendered
// static page (scripts/prerender.mjs) keeps real <figure> frames for readers and
// crawlers without JS; this is the hydrated, interactive form.
export function mediaItem(m, type = m.type || (m.poster || /\.(mp4|webm|mov)$/i.test(m.src) ? 'video' : 'img')) {
  const item = { type, src: withBase(m.src) }
  if (m.alt) item.alt = m.alt
  if (m.title) item.title = m.title
  if (m.poster) item.poster = withBase(m.poster)
  if (m.start) item.start = m.start
  if (m.width && m.height) Object.assign(item, { width: m.width, height: m.height })
  return item
}

// an entry's pictures, video or Spotify player, as the media window takes them
// (null when it has none): a moment with several pictures hands over all of them
export function entryMedia(e) {
  const media = e.video
    ? mediaItem(e.video, 'video')
    : e.spotify
      ? { type: 'spotify', src: e.spotify.src, title: e.spotify.title || '' } // an embed: its URL is absolute
      : e.image
        ? mediaItem(e.image, 'img')
        : null
  if (!media) return null
  const list = media.type === 'img' && e.images?.length > 1 ? e.images.map((m) => mediaItem(m, 'img')) : [media]
  return list.map((m) => ({ ...m, alt: m.alt || e.title }))
}
export const entryPath = (e) => (e.slug ? `~/projects/${e.slug}` : `~/timeline/${e.id || ''}`)

function mediaRef(item, label) {
  const ref = el('button', { class: `media-ref media-ref-${item.type}`, type: 'button' })
  ref.dataset.media = JSON.stringify(item)
  ref.append(
    el('span', { class: 'mr-icon', 'aria-hidden': 'true', text: item.type === 'video' ? '▶' : '▣' }),
    el('span', { class: 'mr-label', text: label }),
    el('span', { class: 'mr-cap', text: item.title || item.alt || '' }),
    el('span', { class: 'mr-go', 'aria-hidden': 'true', text: '[view]' })
  )
  return ref
}

export function renderFrame(img, label) {
  return mediaRef(mediaItem(img, 'img'), label)
}

export function renderVideoFrame(v, label) {
  return mediaRef(mediaItem(v, 'video'), label)
}

export function renderProject(p) {
  const article = el('article', { class: 'project', 'data-path': `~/projects/${p.slug}` })
  article.append(el('h2', { text: p.title }))
  const meta = []
  if (p.year) meta.push(p.year)
  meta.push(`~/projects/${p.slug}`)
  article.append(el('div', { class: 'meta', text: meta.join(' · ') }))

  const desc = el('div', { class: 'desc' })
  for (const para of p.description.split('\n\n')) {
    desc.append(el('p', { text: para }))
  }
  article.append(desc)

  const videos = p.videos || []
  const refs = el('div', { class: 'media-refs' })
  videos.forEach((v, i) => refs.append(renderVideoFrame(v, `vid ${String(i + 1).padStart(2, '0')}/${String(videos.length).padStart(2, '0')}`)))
  p.images.forEach((img, i) => refs.append(renderFrame(img, `img ${String(i + 1).padStart(2, '0')}/${String(p.images.length).padStart(2, '0')}`)))
  if (refs.childNodes.length) article.append(refs)

  if (p.links.length) {
    const ul = el('ul', { class: 'links' })
    for (const l of p.links) {
      ul.append(el('li', {}, [el('a', { href: l.url, rel: 'noopener', text: l.label })]))
    }
    article.append(ul)
  }

  article.append(el('a', { class: 'nav-back', href: withBase('/'), text: '[← back to all projects]' }))
  return article
}

// home: the intro, then the whole story as the timeline list (every project is
// on it)
export function renderHome(entries) {
  const frag = document.createDocumentFragment()
  frag.append(
    block([
      el('p', {
        text:
          'Welcome to my site. I’m the Director of Engineering at The Desire Company. I’ve spent ' +
          '20 years building software, systems and teams for startups, agencies and ' +
          'festivals, and all of it is on the timeline below.',
      }),
    ])
  )
  const hint = renderHint(
    `type <code>help</code> for commands, <code>ls</code> for a plain list of projects, <code>open &lt;slug&gt;</code> to view one — or just click around.`
  )
  frag.append(hint)
  frag.append(renderTimeline(entries, { back: false }))
  return frag
}

// the folded line: "earlier · 1985–2003 · 38 entries" (newest first in, oldest last)
export function earlierSummary(earlier) {
  const from = Math.floor(earlier[earlier.length - 1].start)
  const to = Math.floor(earlier[0].start)
  return `earlier · ${from}–${to} · ${earlier.length} entries`
}

// Text form of the timeline: what the terminal prints, what crawlers and
// no-WebGL visitors get (the 3D view opens in its own window beside it).
export function renderTimeline(entries, { back = true } = {}) {
  const article = el('article', { class: 'project timeline' })
  article.append(el('h2', { text: 'Timeline' }))
  const first = entries[0].label.match(/\d{4}/)?.[0] ?? ''
  article.append(el('div', { class: 'meta', text: `${first} → present · ${entries.length} entries · newest first · ~/timeline` }))
  // newest first; the years before the story starts fold into one line
  const item = (e) => {
    // a moment within a role is marked as part of it
    const li = el('li', { class: `tml-item tml-${e.kind}${e.within ? ' tml-within' : ''}` })
    // the side window (and the 3D timeline behind) follow the entry in focus
    li.dataset.id = e.id
    li.dataset.path = entryPath(e)
    if (entryMedia(e)) li.classList.add('tml-has-media')
    li.append(
      el('span', { class: 'tml-when', text: e.label }),
      el('span', { class: 'tml-kind', text: `[${e.kind}]` }),
      e.slug
        ? el('a', { class: 'tml-what', href: withBase(`/projects/${e.slug}`), text: e.title })
        : el('span', { class: 'tml-what', text: e.title })
    )
    if (!e.slug && e.description) li.append(el('span', { class: 'tml-note', text: e.description }))
    if (e.skills.length) li.append(el('span', { class: 'tml-skills', text: e.skills.join(' · ') }))
    return li
  }
  const { recent, earlier } = splitTimeline(entries)
  const ol = el('ol', { class: 'tml-list' }, recent.map(item))
  article.append(ol)
  if (earlier.length) {
    const details = el('details', { class: 'tml-earlier' })
    details.append(
      el('summary', { text: earlierSummary(earlier) }),
      el('ol', { class: 'tml-list' }, earlier.map(item))
    )
    article.append(details)
  }
  if (back) article.append(el('a', { class: 'nav-back', href: withBase('/'), text: '[← back home]' }))
  return article
}

export function renderAbout(projects) {
  const article = el('article', { class: 'project about', 'data-path': '~/about' })
  article.append(el('h2', { text: 'Karl Steltenpohl' }))
  article.append(el('div', { class: 'meta', text: 'director of engineering · vj · maker' }))
  const desc = el('div', { class: 'desc' })
  desc.append(
    el('p', {
      text:
        'I’m the Director of Engineering at The Desire Company. I’ve spent 20 years building ' +
        'software, systems and teams for startups, agencies and festivals — from ' +
        'full-stack web platforms and high-traffic festival sites to financial ' +
        'tools and creative coding experiments.',
    }),
    el('p', {
      text:
        'I’m also the maker of ' +
        'VISUALZ, a VJ workstation for live visual performance, and the CVJ-1 VJ deck.',
    }),
    el('p', { text: `This terminal holds ${projects.length} projects — type 'ls' to list them.` })
  )
  article.append(desc)
  article.append(
    el('div', { class: 'media-refs' }, [renderFrame({ src: '/images/profile.jpg', alt: 'Karl Steltenpohl' }, 'img profile.jpg')])
  )
  return article
}

export function renderContact() {
  const article = el('article', { class: 'project contact' })
  article.append(el('h2', { text: 'Contact' }))
  const ul = el('ul', { class: 'links' })
  // email assembled at render time — real mailto for humans, absent from static HTML
  const addr = ['karl', 'steltenpohl'].join('.') + '@' + ['gmail', 'com'].join('.')
  ul.append(
    el('li', {}, [el('a', { href: 'mailto:' + addr, text: addr })]),
    el('li', {}, [
      el('a', {
        href: 'https://www.instagram.com/karl.steltenpohl',
        rel: 'me noopener',
        text: 'instagram/karl.steltenpohl',
      }),
    ]),
    el('li', {}, [
      el('a', {
        href: 'https://www.instagram.com/robotandpuppy',
        rel: 'me noopener',
        text: 'instagram/robotandpuppy',
      }),
    ]),
    el('li', {}, [
      el('a', {
        href: 'https://www.linkedin.com/in/karl-steltenpohl-26ab338/',
        rel: 'me noopener',
        text: 'linkedin/karl-steltenpohl',
      }),
    ]),
    el('li', {}, [
      el('a', { href: 'https://x.com/madchops1', rel: 'me noopener', text: 'x/madchops1' }),
    ])
  )
  article.append(ul)
  return article
}

export function renderHelp(commands) {
  const div = el('div', { class: 'help-table', role: 'table' })
  for (const def of commands) {
    if (def.hidden) continue
    div.append(
      el('span', { class: 'cmd-name', text: def.usage || def.name }),
      el('span', { class: 'cmd-desc', text: def.desc })
    )
  }
  return div
}
