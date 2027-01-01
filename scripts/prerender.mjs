// Post-build prerender: stamps a real static HTML page for each project at
// dist/projects/<slug>.html (GitHub Pages serves .html extensionless, so the
// live /projects/<slug> URLs survive the migration byte-for-byte), injects the
// home listing + per-page meta/OG + schema.org JSON-LD, and generates
// sitemap.xml + 404.html.
// The content markup mirrors src/render.js — scripts/verify.mjs guards drift.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'

const ORIGIN = 'https://karlsteltenpohl.com'
const SITE_TITLE = 'Karl Steltenpohl — Director of Engineering'
// Served-URL prefix ('' on the custom domain, '/karlsteltenpohl-v2026' on the
// github.io preview). Canonical/OG/sitemap URLs always use ORIGIN, not BASE.
const BASE = (process.env.BASE_PATH || '').replace(/\/$/, '')

const dist = new URL('../dist/', import.meta.url)
const shell = await readFile(new URL('index.html', dist), 'utf8')
const projects = JSON.parse(
  await readFile(new URL('../src/data/projects.json', import.meta.url), 'utf8')
)

// old project slugs → their new slug (a project that was split or renamed)
const redirects = JSON.parse(
  await readFile(new URL('../src/data/redirects.json', import.meta.url), 'utf8')
)

const moments = JSON.parse(
  await readFile(new URL('../src/data/timeline.json', import.meta.url), 'utf8')
)
const { buildTimeline, splitTimeline } = await import('../src/timeline-data.js')
const timeline = buildTimeline(projects, moments)

const esc = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

const truncate = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…')

function echoHtml(cmd) {
  return `<div class="echo"><span class="user">guest@karlsteltenpohl.com:~$ </span><span class="cmd">${esc(cmd)}</span></div>`
}

function lsHtml() {
  const rows = projects
    .map(
      (p) =>
        `<a class="ls-row" href="${BASE}/projects/${p.slug}">` +
        `<span class="ls-slug">${esc(p.slug)}</span>` +
        `<span class="${p.year ? 'ls-year' : 'ls-year ls-year-empty'}">${esc(p.year || '····')}</span>` +
        `<span class="ls-title">${esc(p.title)}</span></a>`
    )
    .join('\n')
  return (
    `<nav class="ls" aria-label="projects"><div class="ls-total">total ${projects.length}</div>` +
    `<div class="ls-head" aria-hidden="true"><span>slug</span><span>year</span><span>title</span></div>\n${rows}</nav>`
  )
}

function projectHtml(p) {
  const meta = [p.year, `~/projects/${p.slug}`].filter(Boolean).join(' · ')
  const desc = p.description
    .split('\n\n')
    .map((t) => `<p>${esc(t)}</p>`)
    .join('\n')
  const figures = p.images
    .map((img, i) => {
      const dims = img.width && img.height ? ` width="${img.width}" height="${img.height}"` : ''
      const load = i === 0 ? ' fetchpriority="high"' : ' loading="lazy"'
      return (
        `<figure class="frame"><span class="frame-label" aria-hidden="true">img: ${String(i + 1).padStart(2, '0')} / ${p.images.length}</span>` +
        `<span class="img-wrap"><img src="${BASE}${esc(img.src)}" alt="${esc(img.alt)}"${dims}${load} decoding="async"></span></figure>`
      )
    })
    .join('\n')
  const vids = p.videos || []
  const videos = vids
    .map((v, i) => {
      const dims = v.width && v.height ? ` width="${v.width}" height="${v.height}"` : ''
      const poster = v.poster ? ` poster="${BASE}${esc(v.poster)}"` : ''
      return (
        `<figure class="frame frame-video"><span class="frame-label" aria-hidden="true">vid: ${String(i + 1).padStart(2, '0')} / ${vids.length}</span>` +
        `<span class="vid-wrap"><video src="${BASE}${esc(v.src)}${v.start ? `#t=${Number(v.start)}` : ''}" controls preload="none" playsinline aria-label="${esc(v.title || '')}"${poster}${dims}></video></span>` +
        (v.title ? `<figcaption>${esc(v.title)}</figcaption>` : '') +
        `</figure>`
      )
    })
    .join('\n')
  const links = p.links.length
    ? `<ul class="links">${p.links
        .map((l) => `<li><a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a></li>`)
        .join('')}</ul>`
    : ''
  return (
    `${echoHtml('open ' + p.slug)}<article class="project"><h2>${esc(p.title)}</h2>` +
    `<div class="meta">${esc(meta)}</div><div class="desc">${desc}</div>\n${videos}\n${figures}\n${links}` +
    `<a class="nav-back" href="${BASE}/">[← back to all projects]</a></article>`
  )
}

function homeHtml() {
  return (
    `${echoHtml('home')}<div class="block"><p>Welcome to my site. I’m the Director of Engineering at The Desire Company. I’ve spent ` +
    `20 years building software, systems and teams for startups, agencies and ` +
    `festivals, and all of it is on the timeline below.</p></div>` +
    `<div class="hint">type <code>help</code> for commands, <code>ls</code> for a plain list of projects, <code>open &lt;slug&gt;</code> to view one — or just click around.</div>\n` +
    timelineHtml()
  )
}

// mirrors renderTimeline() in src/render.js as the home page shows it (no
// back link)
function timelineHtml() {
  const first = timeline[0].label.match(/\d{4}/)?.[0] ?? ''
  const item = (e) => {
    const what = e.slug
      ? `<a class="tml-what" href="${BASE}/projects/${e.slug}">${esc(e.title)}</a>`
      : `<span class="tml-what">${esc(e.title)}</span>`
    const note = !e.slug && e.description ? `<span class="tml-note">${esc(e.description)}</span>` : ''
    const skills = e.skills.length ? `<span class="tml-skills">${esc(e.skills.join(' · '))}</span>` : ''
    return (
      `<li class="tml-item tml-${e.kind}${e.within ? ' tml-within' : ''}"><span class="tml-when">${esc(e.label)}</span>` +
      `<span class="tml-kind">[${e.kind}]</span>${what}${note}${skills}</li>`
    )
  }
  // newest first, the years before the story starts folded (as in render.js)
  const { recent, earlier } = splitTimeline(timeline)
  const folded = earlier.length
    ? `<details class="tml-earlier"><summary>${esc(
        `earlier · ${Math.floor(earlier[earlier.length - 1].start)}–${Math.floor(earlier[0].start)} · ${earlier.length} entries`
      )}</summary><ol class="tml-list">\n${earlier.map(item).join('\n')}</ol></details>`
    : ''
  return (
    `<article class="project timeline"><h2>Timeline</h2>` +
    `<div class="meta">${esc(`${first} → present · ${timeline.length} entries · newest first · ~/timeline`)}</div>` +
    `<ol class="tml-list">\n${recent.map(item).join('\n')}</ol>${folded}</article>`
  )
}

// ---- structured data (schema.org JSON-LD) ----
// Follows Google's structured-data guidelines: JSON-LD in <head>, absolute
// URLs, and only facts a reader can also see on the page (masthead tagline,
// footer links, project copy). Nodes are linked by @id; ids are not resolved
// across pages, so every page carries its own Person + WebSite nodes.
// Deliberately no Product/SoftwareApplication types: their rich results need
// price/rating fields this site doesn't have.
const PERSON_ID = `${ORIGIN}/#person`
const WEBSITE_ID = `${ORIGIN}/#website`
const PROFILE_IMAGE = {
  '@type': 'ImageObject',
  url: `${ORIGIN}/images/profile.jpg`,
  width: 750,
  height: 750,
}

const personNode = {
  '@type': 'Person',
  '@id': PERSON_ID,
  name: 'Karl Steltenpohl',
  url: `${ORIGIN}/`,
  image: PROFILE_IMAGE,
  jobTitle: 'Director of Engineering',
  worksFor: { '@type': 'Organization', name: 'The Desire Company', url: 'https://thedesirecompany.com' },
  description:
    'Director of Engineering at The Desire Company. Founder of VISUALZ and creator of the CVJ-1. ' +
    '20 years building software, teams, platforms, hardware, fintech, ecommerce, events, creative code, and production AI agents.',
  sameAs: [
    'https://www.linkedin.com/in/karl-steltenpohl-26ab338/',
    'https://github.com/madchops1',
    'https://x.com/madchops1',
    'https://www.instagram.com/karl.steltenpohl',
    'https://www.instagram.com/robotandpuppy',
  ],
}

const websiteNode = {
  '@type': 'WebSite',
  '@id': WEBSITE_ID,
  url: `${ORIGIN}/`,
  name: 'Karl Steltenpohl',
  description: 'Karl Steltenpohl, Director of Engineering: 20 years building software, systems and teams.',
  inLanguage: 'en',
  publisher: { '@id': PERSON_ID },
}

// '<' is escaped so no string value can close the <script> element early
const jsonLd = (graph) =>
  `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': graph,
  }).replaceAll('<', '\\u003c')}</script>`

// date of the commit being built; the home page changes with nearly every one
function lastModified() {
  try {
    return execFileSync('git', ['log', '-1', '--format=%cI'], {
      cwd: new URL('..', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

// Past employers come from the `employer` field on role entries in
// projects.json (newest first, one node per company). They go on the home
// page's Person only: that is where the role titles naming them are listed.
function pastEmployers() {
  const byName = new Map()
  for (const { employer } of projects) {
    if (employer && !byName.has(employer.name)) {
      byName.set(employer.name, {
        '@type': 'Organization',
        name: employer.name,
        ...(employer.url && { url: employer.url }),
      })
    }
  }
  return [...byName.values()]
}

function homeJsonLd() {
  const modified = lastModified()
  return jsonLd([
    websiteNode,
    {
      '@type': 'ProfilePage',
      '@id': `${ORIGIN}/#profilepage`,
      url: `${ORIGIN}/`,
      name: SITE_TITLE,
      inLanguage: 'en',
      isPartOf: { '@id': WEBSITE_ID },
      mainEntity: { '@id': PERSON_ID },
      primaryImageOfPage: PROFILE_IMAGE,
      ...(modified && { dateModified: modified }),
    },
    {
      ...personNode,
      alumniOf: pastEmployers(),
      knowsAbout: [
        'Software engineering',
        'Engineering leadership',
        'Full-stack development',
        'DevSecOps',
        'Fintech',
        'Ecommerce',
        'SaaS',
        'Creative coding',
        'VJ software and live-visual hardware',
        'Production AI agents',
      ],
    },
    {
      '@type': 'Organization',
      name: 'VISUALZ',
      url: 'https://visualzstudio.com',
      founder: { '@id': PERSON_ID },
    },
    {
      '@type': 'ItemList',
      '@id': `${ORIGIN}/#projects`,
      name: 'Projects by Karl Steltenpohl',
      numberOfItems: projects.length,
      itemListElement: projects.map((p, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: p.title,
        url: `${ORIGIN}/projects/${p.slug}`,
      })),
    },
  ])
}

function projectJsonLd(p, metaDescription) {
  const url = `${ORIGIN}/projects/${p.slug}`
  const year = p.year?.match(/\d{4}/)?.[0]
  const images = p.images.map((img, i) => ({
    '@type': 'ImageObject',
    '@id': `${url}#image-${i + 1}`,
    url: `${ORIGIN}${img.src}`,
    ...(img.width && img.height && { width: img.width, height: img.height }),
    caption: img.alt,
  }))
  return jsonLd([
    {
      '@type': 'WebPage',
      '@id': `${url}#webpage`,
      url,
      name: p.title,
      description: metaDescription,
      inLanguage: 'en',
      isPartOf: { '@id': WEBSITE_ID },
      breadcrumb: { '@id': `${url}#breadcrumb` },
      primaryImageOfPage: { '@id': images[0]['@id'] },
      mainEntity: { '@id': `${url}#work` },
      ...(p.links.length && { significantLink: p.links.map((l) => l.url) }),
    },
    {
      '@type': 'CreativeWork',
      '@id': `${url}#work`,
      name: p.title,
      description: p.description.replace(/\s*\n+\s*/g, ' '),
      url,
      mainEntityOfPage: { '@id': `${url}#webpage` },
      image: images,
      creator: { '@id': PERSON_ID },
      ...(year && { dateCreated: year }),
      inLanguage: 'en',
    },
    {
      '@type': 'BreadcrumbList',
      '@id': `${url}#breadcrumb`,
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Projects', item: `${ORIGIN}/` },
        { '@type': 'ListItem', position: 2, name: p.title, item: url },
      ],
    },
    personNode,
    websiteNode,
  ])
}

function stampPage({ content, title, description, canonicalPath, ogImage, ogType, extraHead = '' }) {
  let html = shell
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
  html = html.replace(
    /<meta name="description" content="[^"]*"/,
    `<meta name="description" content="${esc(description)}"`
  )
  html = html.replace(
    /<link rel="canonical" href="[^"]*"/,
    `<link rel="canonical" href="${ORIGIN}${canonicalPath}"`
  )
  const og = [
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:type" content="${ogType}" />`,
    `<meta property="og:url" content="${ORIGIN}${canonicalPath}" />`,
    `<meta property="og:image" content="${ORIGIN}${ogImage}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    extraHead,
  ].join('\n  ')
  html = html.replace('</head>', `  ${og}\n</head>`)
  html = html.replace('<!--ssr-->', content)
  return html
}

// project pages
await mkdir(new URL('projects/', dist), { recursive: true })
for (const p of projects) {
  const description = truncate(p.description.replace(/\n+/g, ' '), 155)
  const html = stampPage({
    content: projectHtml(p),
    title: `${p.title} — Karl Steltenpohl`,
    description,
    canonicalPath: `/projects/${p.slug}`,
    ogImage: p.images[0].src,
    ogType: 'article',
    extraHead: projectJsonLd(p, description),
  })
  await writeFile(new URL(`projects/${p.slug}.html`, dist), html)
}

// home: the intro and the whole timeline
const HOME_DESCRIPTION =
  "Karl Steltenpohl is the Director of Engineering at The Desire Company. 20 years building software, systems and teams, on one timeline that builds itself in 3D. Type 'help' to look around."
await writeFile(
  new URL('index.html', dist),
  stampPage({
    content: homeHtml(),
    title: SITE_TITLE,
    description: HOME_DESCRIPTION,
    canonicalPath: '/',
    ogImage: '/images/profile.jpg',
    ogType: 'website',
    extraHead: homeJsonLd(),
  })
)

// /timeline was its own page; it is the home page now. Old links still load,
// with the same content and home as the canonical URL (and no sitemap entry).
await writeFile(
  new URL('timeline.html', dist),
  stampPage({
    content: homeHtml(),
    title: SITE_TITLE,
    description: HOME_DESCRIPTION,
    canonicalPath: '/',
    ogImage: '/images/profile.jpg',
    ogType: 'website',
    extraHead: homeJsonLd(),
  })
)

// old project URLs forward to the project's new page. GitHub Pages can't send
// a real 301, so each is a tiny page: canonical + meta refresh, and a script
// that keeps any #hash or ?query. Not in the sitemap.
for (const [from, to] of Object.entries(redirects)) {
  const target = `${BASE}/projects/${to}`
  await writeFile(
    new URL(`projects/${from}.html`, dist),
    `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Moved — ${esc(SITE_TITLE)}</title>
<link rel="canonical" href="${ORIGIN}/projects/${to}" />
<meta name="robots" content="noindex" />
<meta http-equiv="refresh" content="0; url=${target}" />
<script>location.replace(${JSON.stringify(target)} + location.search + location.hash)</script>
</head>
<body><p>This page moved to <a href="${target}">${ORIGIN}/projects/${to}</a>.</p></body>
</html>
`
  )
}

// 404 — a real error page, terminal-styled
await writeFile(
  new URL('404.html', dist),
  stampPage({
    content:
      `${echoHtml('open ???')}<div class="error">zsh: no such file or directory</div>` +
      `<div class="hint">try <a href="${BASE}/">home</a> or <code>ls</code> — all projects live under /projects/&lt;slug&gt;</div>${lsHtml()}`,
    title: `404 — ${SITE_TITLE}`,
    description: 'No such file or directory.',
    canonicalPath: '/404.html',
    ogImage: '/images/profile.jpg',
    ogType: 'website',
    extraHead: '<meta name="robots" content="noindex" />',
  })
)

// sitemap
const urls = ['/', ...projects.map((p) => `/projects/${p.slug}`)]
const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
  urls.map((u) => `  <url><loc>${ORIGIN}${u}</loc></url>`).join('\n') +
  `\n</urlset>\n`
await writeFile(new URL('sitemap.xml', dist), sitemap)

console.log(`prerendered ${projects.length} project pages + home (+ /timeline alias) + ${Object.keys(redirects).length} redirect(s) + 404 + sitemap (${urls.length} urls)`)
