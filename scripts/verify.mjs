// Build gate: fails the build (and therefore the deploy) unless every project
// is present and complete in dist/ — the 26 migrated from the old site plus any
// added since (StraightPath Forward, Realtime Fetch).
import { readFile, readdir, stat } from 'node:fs/promises'

const SLUGS = [
  'cvj-1',
  'visualz',
  'the-desire-company',
  'realtimefetch',
  'straightpathforward',
  '58peaks',
  'visualz-v2',
  'visualz-v1',
  'robot-and-puppy-2',
  'robot-and-puppy-1',
  'json-threejs-character-generator',
  'dutchess-ai',
  'oranj-financial-advisor-tools',
  'botmap-sitemap-generator',
  'bonnaroo-website-2016',
  'outsidelands-website-2016',
  'label-insight',
  'barchart',
  'goreturnme',
  'tatanka-php-framework',
  'music-dealers',
  'lightology',
  'etecc',
  'melba-toast-for-everyday-health',
  'philips-internal-desktop-tool',
  'hp-moms-for-simplicity',
  'warwick-publishing',
  'etw',
  'fox-valley-values',
]

const dist = new URL('../dist/', import.meta.url)
const BASE = (process.env.BASE_PATH || '').replace(/\/$/, '')
const errors = []
const check = (cond, msg) => {
  if (!cond) errors.push(msg)
}

// schema.org JSON-LD: exactly one block per page, valid JSON, returned as a
// flat list of graph nodes ([] when missing/invalid — reported via check)
function ldGraph(html, label) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
  check(blocks.length === 1, `${label}: expected 1 JSON-LD block, found ${blocks.length}`)
  if (blocks.length !== 1) return []
  try {
    const data = JSON.parse(blocks[0][1])
    check(data['@context'] === 'https://schema.org', `${label}: JSON-LD @context is not schema.org`)
    return Array.isArray(data['@graph']) ? data['@graph'] : []
  } catch (e) {
    check(false, `${label}: JSON-LD does not parse (${e.message})`)
    return []
  }
}
const ldNode = (graph, type) => graph.find((n) => n['@type'] === type)
const ORIGIN = 'https://karlsteltenpohl.com'

// old slugs that forward to a project's new page (src/data/redirects.json)
const REDIRECTS = JSON.parse(await readFile(new URL('../src/data/redirects.json', import.meta.url), 'utf8'))

// exactly the expected project pages (redirect pages are checked below)
const pageFiles = (await readdir(new URL('projects/', dist)).catch(() => []))
  .filter((f) => f.endsWith('.html'))
  .map((f) => f.replace(/\.html$/, ''))
  .filter((f) => !(f in REDIRECTS))
check(
  pageFiles.length === SLUGS.length,
  `expected ${SLUGS.length} project pages, found ${pageFiles.length}`
)
for (const slug of SLUGS) check(pageFiles.includes(slug), `missing page: projects/${slug}.html`)
for (const f of pageFiles) check(SLUGS.includes(f), `unexpected page: projects/${f}.html`)

// per-page content
for (const slug of SLUGS) {
  let html = ''
  try {
    html = await readFile(new URL(`projects/${slug}.html`, dist), 'utf8')
  } catch {
    continue // missing page already reported
  }
  check(/<title>.+ — Karl Steltenpohl<\/title>/.test(html), `${slug}: bad <title>`)
  check(
    /<meta name="description" content=".{10,}"/.test(html),
    `${slug}: empty meta description`
  )
  check(
    html.includes(`<link rel="canonical" href="https://karlsteltenpohl.com/projects/${slug}"`),
    `${slug}: bad canonical`
  )
  check(
    /<meta property="og:image" content="https:\/\/karlsteltenpohl\.com\/images\//.test(html),
    `${slug}: og:image not absolute`
  )
  check(html.includes('class="project"'), `${slug}: missing project markup`)
  check(html.includes('class="frame"'), `${slug}: missing image frame markup`)

  const imgs = [...html.matchAll(/<img src="([^"]*\/images\/projects\/[^"]+)"/g)].map((m) => m[1])
  check(imgs.length >= 1, `${slug}: no project images in page`)
  for (const src of imgs) {
    check(src.startsWith(`${BASE}/images/`), `${slug}: image src not under base: ${src}`)
    const distPath = src.slice(BASE.length + 1)
    const s = await stat(new URL(distPath, dist)).catch(() => null)
    check(s && s.size > 5 * 1024, `${slug}: image missing or tiny in dist: ${src}`)
  }

  // structured data: the work, its breadcrumb, and the person it is credited to
  const graph = ldGraph(html, slug)
  const url = `${ORIGIN}/projects/${slug}`
  const work = ldNode(graph, 'CreativeWork')
  check(work?.url === url, `${slug}: JSON-LD CreativeWork missing or wrong url`)
  check(work?.name && work?.description, `${slug}: JSON-LD CreativeWork missing name/description`)
  check(
    work?.image?.length >= 1 && work.image.every((i) => i.url?.startsWith(`${ORIGIN}/images/`)),
    `${slug}: JSON-LD images missing or not absolute`
  )
  const person = ldNode(graph, 'Person')
  check(
    person?.name === 'Karl Steltenpohl' && work?.creator?.['@id'] === person['@id'],
    `${slug}: JSON-LD creator does not resolve to the Person node`
  )
  const crumbs = ldNode(graph, 'BreadcrumbList')?.itemListElement ?? []
  check(
    crumbs.length === 2 && crumbs[1].item === url,
    `${slug}: JSON-LD breadcrumb missing or not ending at the page`
  )
  check(ldNode(graph, 'WebPage')?.url === url, `${slug}: JSON-LD WebPage missing or wrong url`)
}

// home lists all 26
const home = await readFile(new URL('index.html', dist), 'utf8').catch(() => '')
for (const slug of SLUGS) {
  check(home.includes(`href="${BASE}/projects/${slug}"`), `home: missing link to ${slug}`)
}

// home structured data: site name, profile page about the person, project list
const homeGraph = ldGraph(home, 'home')
check(ldNode(homeGraph, 'WebSite')?.url === `${ORIGIN}/`, 'home: JSON-LD WebSite missing or wrong url')
const homePerson = ldNode(homeGraph, 'Person')
check(homePerson?.sameAs?.length >= 1, 'home: JSON-LD Person missing sameAs')
check(
  homePerson?.alumniOf?.length >= 1 && homePerson.alumniOf.every((o) => o.name),
  'home: JSON-LD Person missing past employers (alumniOf)'
)
check(
  homePerson && ldNode(homeGraph, 'ProfilePage')?.mainEntity?.['@id'] === homePerson['@id'],
  'home: JSON-LD ProfilePage mainEntity does not resolve to the Person node'
)
const listed = (ldNode(homeGraph, 'ItemList')?.itemListElement ?? []).map((i) => i.url)
for (const slug of SLUGS) {
  check(listed.includes(`${ORIGIN}/projects/${slug}`), `home: JSON-LD ItemList missing ${slug}`)
}

// the home page is the timeline: every project on it, plus timeline-only moments
check(home.includes('class="project timeline"'), 'home: missing the timeline list')
const timelineItems = [...home.matchAll(/class="tml-item /g)].length
check(
  timelineItems >= SLUGS.length,
  `home: expected at least ${SLUGS.length} timeline entries, found ${timelineItems}`
)
// /timeline is an alias of home that points search engines there
const timelinePage = await readFile(new URL('timeline.html', dist), 'utf8').catch(() => '')
check(timelinePage.includes('class="project timeline"'), 'timeline: alias page missing or without timeline markup')
check(timelinePage.includes(`<link rel="canonical" href="${ORIGIN}/"`), 'timeline: alias should be canonical to home')

// each old slug has a forwarding page to a project that exists
for (const [from, to] of Object.entries(REDIRECTS)) {
  check(SLUGS.includes(to), `redirect ${from} → ${to}: no such project`)
  check(!SLUGS.includes(from), `redirect ${from}: a project still uses that slug`)
  const page = await readFile(new URL(`projects/${from}.html`, dist), 'utf8').catch(() => '')
  check(page.includes(`url=${BASE}/projects/${to}"`), `redirect ${from}: missing page or meta refresh to ${to}`)
  check(page.includes(`<link rel="canonical" href="${ORIGIN}/projects/${to}"`), `redirect ${from}: canonical should be ${to}`)
}

// sitemap, CNAME, 404
const sitemap = await readFile(new URL('sitemap.xml', dist), 'utf8').catch(() => '')
const locs = [...sitemap.matchAll(/<loc>/g)].length
// home + one per project
check(locs === SLUGS.length + 1, `sitemap: expected ${SLUGS.length + 1} <loc>, found ${locs}`)
check(
  (await stat(new URL('CNAME', dist)).catch(() => null)) !== null,
  'missing CNAME in dist'
)
check(
  (await stat(new URL('404.html', dist)).catch(() => null)) !== null,
  'missing 404.html in dist'
)

if (errors.length) {
  console.error(`VERIFY FAILED (${errors.length}):`)
  for (const e of errors) console.error('  ✗ ' + e)
  process.exit(1)
}
console.log(`verify ok: ${SLUGS.length} project pages, home timeline, /timeline alias, ${Object.keys(REDIRECTS).length} redirect(s), JSON-LD, sitemap, CNAME, 404`)
