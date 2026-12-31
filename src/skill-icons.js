// Icon for each proficiency badge on the timeline board. Brand marks come from
// simple-icons (one filled 24×24 path), everything else from lucide (stroked
// 24×24 shapes). A skill with no entry here gets its initials instead.
import {
  siPhp, siMysql, siApache, siLinux, siHtml5, siCss, siJavascript, siDotnet, siDrupal, siLaravel,
  siAngular, siTypescript, siNodedotjs, siJquery, siLess, siGrunt, siGulp, siBower, siThreedotjs,
  siPython, siVite, siMidi, siModelcontextprotocol, siApachecassandra, siDocker,
} from 'simple-icons'
import {
  ArrowLeftRight, FileCode, ScrollText, Database, ShoppingCart, Megaphone, Server, Plug, Monitor,
  Table2, PanelsTopLeft, Boxes, GitFork, Rocket, Package, Compass, Infinity as InfinityIcon,
  TrendingUp, Cloud, CloudCog, BrainCircuit, ChartCandlestick, Box, PenTool, Bug, Search,
  CircuitBoard, Users, Layers, ClipboardCheck, Target, GraduationCap, Palette, Globe,
  Puzzle, Blend, Bot, Pointer, MountainSnow, Tornado, Backpack, Sailboat, Waves, Drum, Store, PencilRuler, Sparkles, Repeat,
  MessageSquareText, FileSearch, SquareTerminal, SlidersHorizontal, Container, ShieldCheck, Scale,
  Workflow, ServerCog, FlaskConical,
} from 'lucide'

// drawn here in lucide's format (stroked 24×24 shapes): lucide has no mark for these
const Skiing = [
  ['circle', { cx: '16', cy: '4.5', r: '1.5' }],
  ['path', { d: 'M14.5 7.8l-3 5.7 3.5 2-1.2 3.8' }],
  ['path', { d: 'M13.5 10L9 8.5' }],
  ['path', { d: 'M9 8.5l-4 5' }],
  ['path', { d: 'M3 16.5l15.5 5a2 2 0 0 0 2.5-1' }],
]
const Skateboarding = [
  ['path', { d: 'M2.5 10c1 1.5 2 2 3.5 2h12c1.5 0 2.5-.5 3.5-2' }],
  ['circle', { cx: '7.5', cy: '15.5', r: '1.8' }],
  ['circle', { cx: '16.5', cy: '15.5', r: '1.8' }],
]
const Surfing = [
  ['path', { d: 'M7 16c-.5-5 4-11 12-13 .5 5-4 11-12 13z' }],
  ['path', { d: 'M10.5 12.5l4-4' }],
  ['path', { d: 'M2 20.5c1.7-1.3 3.3-1.3 5 0s3.3 1.3 5 0 3.3-1.3 5 0 3.3 1.3 5 0' }],
]
const Snowboarding = [
  ['circle', { cx: '13.5', cy: '3.5', r: '1.5' }],
  ['path', { d: 'M6.5 10.5l6-2.5 5.5 1.5' }],
  ['path', { d: 'M12.5 8l-.5 5' }],
  ['path', { d: 'M8.5 17.5l3.5-4.5 3.5 2.5-.5 4' }],
  ['path', { d: 'M3.6 14.800a1.6 1.6 0 0 0 .9 2.400l14.5 4.400a1.6 1.6 0 0 0 2-1' }],
]
const Xylophone = [
  ['path', { d: 'M4 9.5v11.5' }],
  ['path', { d: 'M9.3 10.500v9.5' }],
  ['path', { d: 'M14.7 11.500v7.5' }],
  ['path', { d: 'M20 12.500v5.5' }],
  ['circle', { cx: '10', cy: '6', r: '1.2' }],
  ['path', { d: 'M9 5.300l-5.5-3' }],
  ['circle', { cx: '15.5', cy: '7', r: '1.2' }],
  ['path', { d: 'M16.5 6.300l5-3.8' }],
]
const Drumset = [
  ['circle', { cx: '12', cy: '16', r: '4.5' }],
  ['circle', { cx: '12', cy: '16', r: '0.8' }],
  ['rect', { x: '7.5', y: '5', width: '3', height: '3', rx: '1' }],
  ['rect', { x: '13.5', y: '5', width: '3', height: '3', rx: '1' }],
  ['path', { d: 'M1.5 6l4-1M3.5 5.5v16' }],
  ['path', { d: 'M22.5 6l-4-1M20.5 5.5v16' }],
]

const ICONS = {
  PHP: siPhp,
  MySQL: siMysql,
  Apache: siApache,
  Linux: siLinux,
  HTML: siHtml5,
  CSS: siCss,
  JavaScript: siJavascript,
  AJAX: ArrowLeftRight,
  'Classic ASP': FileCode,
  'ASP.NET': siDotnet,
  VBScript: ScrollText,
  SQL: Database,
  eCommerce: ShoppingCart,
  'Campaign sites': Megaphone,
  Infrastructure: Server,
  'API design': Plug,
  'Desktop apps': Monitor,
  'Database design': Table2,
  'CMS development': PanelsTopLeft,
  Drupal: siDrupal,
  'Headless Drupal': siDrupal,
  jQuery: siJquery,
  'jQuery UI': siJquery,
  Cassandra: siApachecassandra,
  'Framework design': Boxes,
  'Open source': GitFork,
  Entrepreneurship: Rocket,
  Product: Package,
  Laravel: siLaravel,
  AngularJS: siAngular,
  Angular: siAngular,
  TypeScript: siTypescript,
  'Node.js': siNodedotjs,
  LESS: siLess,
  Grunt: siGrunt,
  Gulp: siGulp,
  Bower: siBower,
  'Technical direction': Compass,
  DevOps: InfinityIcon,
  'High-traffic scaling': TrendingUp,
  SaaS: CloudCog,
  AWS: Cloud,
  'Machine learning': BrainCircuit,
  'Algorithmic trading': ChartCandlestick,
  'Three.js': siThreedotjs,
  '3D graphics': Box,
  Illustration: PenTool,
  'Web crawling': Bug,
  SEO: Search,
  'Hardware design': CircuitBoard,
  'Software design': PencilRuler,
  'Content marketplace': Store,
  'AI engineering': Sparkles,
  'Loop engineering': Repeat,
  'Engineering leadership': Users,
  'Full-stack': Layers,
  QA: ClipboardCheck,
  'Product strategy': Target,
  Mentoring: GraduationCap,
  'Graphic design': Palette,
  MCP: siModelcontextprotocol,
  'Web scraping': Globe,
  Python: siPython,
  'Browser extensions': Puzzle,
  Shaders: Blend,
  MIDI: siMidi,
  'Generative AI': Bot,
  'Touchscreen UI': Pointer,
  Vite: siVite,
  LLMs: MessageSquareText,
  RAG: FileSearch,
  'Prompt engineering': SquareTerminal,
  'Fine-tuning': SlidersHorizontal,
  ECS: Container,
  Docker: siDocker,
  DevSecOps: ShieldCheck,
  'AI governance': Scale,
  'CI/CD': Workflow,
  'Model serving': ServerCog,
  'Model development': FlaskConical,
  // not skills: the marks on life and peak badges
  Summit: MountainSnow,
  Tornado,
  Backpack,
  Sailboat,
  Lake: Waves,
  Skiing,
  Skateboarding,
  Surfing,
  Snowboarding,
  Xylophone,
  Snare: Drum,
  Drumset,
}

const num = (v) => Number(v) || 0
function shape([tag, a]) {
  const p = new Path2D()
  if (tag === 'path') return new Path2D(a.d)
  if (tag === 'circle') p.arc(num(a.cx), num(a.cy), num(a.r), 0, Math.PI * 2)
  else if (tag === 'ellipse') p.ellipse(num(a.cx), num(a.cy), num(a.rx), num(a.ry), 0, 0, Math.PI * 2)
  else if (tag === 'rect') p.roundRect(num(a.x), num(a.y), num(a.width), num(a.height), num(a.rx ?? a.ry))
  else if (tag === 'line') { p.moveTo(num(a.x1), num(a.y1)); p.lineTo(num(a.x2), num(a.y2)) }
  else if (tag === 'polyline' || tag === 'polygon') {
    const n = String(a.points).trim().split(/[\s,]+/).map(Number)
    for (let i = 0; i + 1 < n.length; i += 2) i ? p.lineTo(n[i], n[i + 1]) : p.moveTo(n[i], n[i + 1])
    if (tag === 'polygon') p.closePath()
  }
  return p
}

// draws the skill's icon into a size×size box centred on (cx, cy), in the
// context's current fill/stroke colour
export function drawSkillIcon(ctx, name, cx, cy, size) {
  const icon = ICONS[name]
  ctx.save()
  if (!icon) {
    const initials = name.split(/[\s\-.]+/).filter(Boolean).map((w) => w[0]).join('').slice(0, 3).toUpperCase()
    ctx.font = `700 ${Math.round(size * 0.5)}px ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(initials, cx, cy)
  } else {
    ctx.translate(cx - size / 2, cy - size / 2)
    ctx.scale(size / 24, size / 24)
    if (icon.path) ctx.fill(new Path2D(icon.path))
    else {
      ctx.lineWidth = 2
      ctx.lineCap = ctx.lineJoin = 'round'
      for (const node of icon) ctx.stroke(shape(node))
    }
  }
  ctx.restore()
}

// Brand colour for a logo, lifted where the official one is too dark to read
// on the board (black marks become near-white). Generic icons have none.
const COLOR_OVERRIDES = { Angular: '#dd0031', AngularJS: '#dd0031' } // current brand hex is near-black
export function skillColor(name) {
  const icon = ICONS[name]
  if (!icon?.hex) return null
  if (COLOR_OVERRIDES[name]) return COLOR_OVERRIDES[name]
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(icon.hex.slice(i, i + 2), 16))
  const lum = () => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  if (lum() < 0.06) return '#e8ecef'
  while (lum() < 0.4) [r, g, b] = [r, g, b].map((v) => Math.round(v + (255 - v) * 0.12))
  return `rgb(${r}, ${g}, ${b})`
}
