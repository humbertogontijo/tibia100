/**
 * Reads the client's Cyclopedia window from a screenshot: what a Bestiary or Bosstiary page says
 * about each monster. Pure: it takes the words OCR found (positions in the crop's pixels) and the
 * crop's pixels, so tests can feed it recorded OCR output.
 *
 * What each page gives:
 * - Bestiary class page (a grid of up to 15 monsters, placed by its sprite buttons; see `spriteGrid`): each monster's stage, `n / 3` under its
 *   name (n stages done, so step n + 1), a green check when complete (step 4), `?` when never
 *   killed. "Unknown" cells are placed by the class's order (race id order, as the client lists).
 *   Badges on the monster's sprite button (66px, badges 20px, 1px inside its top corners): an
 *   orange corner with a soul core at the top left is an Animus Mastery (`isAnimusMasteryUnlocked`),
 *   one at the top right an Echo Warden killed (`isLeaderKilled`, worth charm points).
 * - Monster page (one monster's details): the kill bar under "Total Kills", and the same two
 *   badges, placed from the bar by the client's layout. The bar is three bars side by side, one
 *   per stage, each filling from its stage's start to its end; orange in progress, green once all
 *   are done. Full segments give the step; the number on it gives kills.
 * - Bosstiary page (cards of 8 bosses): the same kill bar per card, with one, two and three stars
 *   under its thirds, lit once that stage is done: the stars give the step, the bar backs them up.
 *
 * Layout facts come from the client's QML (MonstersDialog, BosstiaryDialog, CreatureUnlockProgress,
 * BosstiaryUnlockProgress), in its own pixels; screenshots are scaled from them.
 *
 * Bar numbers are tiny; the step comes from the bar (or stars), and an OCR'd kill count is kept
 * only when it agrees with that step, preferring one that fits how far its segment is filled.
 */
import type { Catalog, MonsterMetric } from '../data/catalog'
import { normalizeLookup } from '../data/catalog'
import { bestiaryStepFromKills, bossStepFromKills, killThresholds } from '../data/characterFile'
import { raceOf } from './gameOrder'
import { BOSS_GRID, CONTENT, DIALOG, MONSTER_GRID, PAGE, TAB, TABS, bossCard, inCard } from './cyclopediaLayout'

export type OcrWord = { text: string; conf: number; x0: number; y0: number; x1: number; y1: number }
export type Pixels = { width: number; height: number; data: Uint8ClampedArray }
export type Rect = { x0: number; y0: number; x1: number; y1: number }

export type ScanFinding = {
  metric: MonsterMetric
  key: string
  name: string
  step: number
  kills?: number
  /** Bestiary badges seen on a class page (only ever set when seen: both unlocks are permanent). */
  animus?: true
  echo?: true
}

/** A bar whose kill count still needs reading (by the caller's digit OCR). */
export type PendingKills = { finding: number; rect: Bar }

export type PageKind = 'bestiaryClass' | 'bestiaryOverview' | 'monster' | 'bosstiary' | 'unknown'

/** A class-page monster whose "n / 3" OCR missed: the caller reads `rect` again for it. */
export type PendingStep = { finding: Omit<ScanFinding, 'step'>; rect: Rect }

export type PageScan = {
  kind: PageKind
  findings: ScanFinding[]
  pendingSteps?: PendingStep[]
  /** Names seen but not placed (unreadable stage, unknown name). */
  skipped: string[]
  pendingKills: PendingKills[]
  /** On a class page read by its grid: the cells with a monster's name (not "Unknown"). */
  named?: number
  /**
   * Boss cards with a name OCR missed: read its title bar again, then the boss is the one that
   * name fits, after `after` alphabetically (the card before's).
   */
  pendingNames?: { rect: Rect; bar: Bar; step: number; after: string | null }[]
}

// ---- words → rows and cells -------------------------------------------------------------------

const cx = (r: Rect) => (r.x0 + r.x1) / 2
const cy = (r: Rect) => (r.y0 + r.y1) / 2
const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  return s[s.length >> 1]!
}

type Cell = Rect & { text: string }

/** Words in reading order, grouped into lines of similar height. */
function rows(words: OcrWord[], h: number): OcrWord[][] {
  const out: OcrWord[][] = []
  for (const w of [...words].sort((a, b) => cy(a) - cy(b))) {
    const row = out.find((r) => Math.abs(cy(r[0]!) - cy(w)) < h * 0.5)
    if (row) row.push(w)
    else out.push([w])
  }
  for (const r of out) r.sort((a, b) => a.x0 - b.x0)
  return out
}

/** A line split where words are far apart: one cell per monster name. */
function cellsOf(row: OcrWord[], h: number): Cell[] {
  const out: Cell[] = []
  for (const w of row) {
    const last = out.at(-1)
    if (last && w.x0 - last.x1 < h * 1.5) {
      last.text += ` ${w.text}`
      last.x1 = Math.max(last.x1, w.x1)
      last.y0 = Math.min(last.y0, w.y0)
      last.y1 = Math.max(last.y1, w.y1)
    } else out.push({ text: w.text, x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 })
  }
  return out
}

const isWord = (w: OcrWord) => w.conf >= 50 && /^[A-Za-z'’().,-]{2,}$/.test(w.text)

// ---- names --------------------------------------------------------------------------------------

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j]!
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = up
    }
  }
  return prev[b.length]!
}

/**
 * Whether a class-page caption can be `name`: the same allowing a few OCR slips, or its start
 * when the client cut a long name short ("Quara Pincher Sc..", the dots not always surviving OCR).
 */
export function captionFits(name: string, caption: string): boolean {
  const q = normalizeLookup(caption)
  const n = normalizeLookup(name)
  if (q.length < 3) return false
  const tol = Math.max(1, Math.floor(q.length * 0.2))
  // Cut short (its dots read): the name is longer than what's shown.
  const cut = /(\.{2,}|…)\s*$/.test(caption)
  if (!cut && editDistance(q, n) <= tol) return true
  return q.length < n.length && (cut || q.length >= n.length * 0.5) && editDistance(q, n.slice(0, q.length)) <= tol
}

/**
 * How well a class-page caption names `name`: 2 when it's the name (allowing a few OCR slips) or
 * its start with the client's dots ("Quara Pincher Sc.."); 1 when it's only the name's start or
 * first words without dots, as when OCR drops the rest ("Orc" of "Orc Warlord"), or its last
 * words, as when OCR drops the first ("Dragon" or "B Spectre" of "Frost Dragon", "Burster Spectre"); else 0.
 */
export function captionQuality(name: string, caption: string): 0 | 1 | 2 {
  const q = normalizeLookup(caption)
  const n = normalizeLookup(name)
  if (q.length < 3) return 0
  const tol = Math.max(1, Math.floor(q.length * 0.2))
  const cut = /(\.{2,}|…)\s*$/.test(caption)
  if (!cut && editDistance(q, n) <= tol) return 2
  if (q.length < n.length && editDistance(q, n.slice(0, q.length)) <= tol) return cut ? 2 : 1
  if (!cut) {
    // Whole last words of the name, after any scrap OCR kept of the first ("B").
    const words = caption.trim().split(/\s+/)
    while (words.length > 1 && normalizeLookup(words[0]!).length <= 2) words.shift()
    const tail = normalizeLookup(words.join(''))
    const nameWords = name.split(/\s+/)
    for (let k = 1; k < nameWords.length; k++) {
      const end = normalizeLookup(nameWords.slice(k).join(''))
      if (tail.length >= 3 && editDistance(tail, end) <= Math.max(1, Math.floor(end.length * 0.2))) return 1
    }
  }
  return 0
}

/** What a caption scores against a monster's name, by `captionQuality`; nothing for no caption. */
const CAPTION_SCORE = [-1, 1, 2]
/** What each monster skipped, or missing, between two cells' places in the order costs. */
const GAP_COST = 1.5
/** The most monsters the catalog's order may be off the game's between two neighbouring cells. */
const MAX_GAP = 3

/**
 * Places a class page's cells (captions, null for "Unknown" or unread; and their grid slots) in
 * the class's order (names). The game lists the class in order, so the cells take rising places,
 * a slot apart; but the catalog's order can be a monster or two off the game's (a monster it files
 * under another class, places differently or lacks), so places may skip or fall short at a cost.
 * The placing where captions fit best wins. Null when no caption fits anywhere.
 */
export function alignCells(captions: (string | null)[], slots: number[], names: string[]): number[] | null {
  const n = captions.length
  const m = names.length
  if (!n || n > m) return null
  const score = (j: number, i: number) => (captions[j] ? CAPTION_SCORE[captionQuality(names[i]!, captions[j]!)]! : 0)
  const best: number[][] = []
  const from: number[][] = []
  // Pages start at multiples of 15: a hair's preference on a tie.
  best.push(names.map((_, i) => score(0, i) + (i % 15 === slots[0]! % 15 ? 0.01 : 0)))
  from.push([])
  for (let j = 1; j < n; j++) {
    const step = slots[j]! - slots[j - 1]!
    const row: number[] = []
    const back: number[] = []
    for (let i = 0; i < m; i++) {
      let top = -Infinity
      let arg = -1
      for (let p = Math.max(0, i - step - MAX_GAP); p <= Math.min(i - 1, i - step + MAX_GAP); p++) {
        const v = best[j - 1]![p]! - GAP_COST * Math.abs(i - p - step)
        if (v > top) [top, arg] = [v, p]
      }
      row.push(top + score(j, i))
      back.push(arg)
    }
    best.push(row)
    from.push(back)
  }
  let i = best[n - 1]!.reduce((a, v, k, all) => (v > all[a]! ? k : a), 0)
  if (best[n - 1]![i] === -Infinity) return null
  const place = new Array<number>(n)
  for (let j = n - 1; j >= 0; j--) {
    place[j] = i
    i = from[j]![i]!
  }
  return captions.some((c, j) => c && captionQuality(names[place[j]!]!, c) > 0) ? place : null
}

/** The catalog monster a read name is, allowing a few OCR slips. */
export function matchName(catalog: Catalog, metric: MonsterMetric, text: string): string | null {
  const q = normalizeLookup(text)
  if (q.length < 3) return null
  const exact = catalog.byName[metric].get(q)
  if (exact) return exact
  let best: string | null = null
  let bestD = Math.max(1, Math.floor(q.length * 0.2)) + 1
  for (const [name, key] of catalog.byName[metric]) {
    if (Math.abs(name.length - q.length) >= bestD) continue
    const d = editDistance(q, name)
    if (d < bestD) [best, bestD] = [key, d]
  }
  return best
}

// ---- pixels -------------------------------------------------------------------------------------

function rgb(img: Pixels, x: number, y: number): [number, number, number] {
  const i = (Math.round(y) * img.width + Math.round(x)) * 4
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!]
}

const clampRect = (img: Pixels, r: Rect): Rect => ({
  x0: Math.max(0, Math.floor(r.x0)),
  y0: Math.max(0, Math.floor(r.y0)),
  x1: Math.min(img.width - 1, Math.ceil(r.x1)),
  y1: Math.min(img.height - 1, Math.ceil(r.y1)),
})

/** Pixels in `r` that look like the client's green "completed" check. */
function greenPixels(img: Pixels, r: Rect): number {
  const c = clampRect(img, r)
  let n = 0
  for (let y = c.y0; y <= c.y1; y++)
    for (let x = c.x0; x <= c.x1; x++) {
      const [R, G, B] = rgb(img, x, y)
      if (G > 110 && G > R * 1.5 && G > B * 1.5) n++
    }
  return n
}

/** The badges' colours: a warm orange gradient (their emblems aside). */
const isWarm = ([r, g, b]: [number, number, number]) => r >= 110 && r - b >= 70 && r >= g
/** The light 1px line the client frames each sprite button with. */
const isFrameLine = ([r, g, b]: [number, number, number]) => r + g + b > 270 && Math.max(r, g, b) - Math.min(r, g, b) < 40

/**
 * The sprite button's frame under a class-page caption: its top line's row and the line's ends.
 * Found as the row, just under the caption, with the longest run of frame-line pixels.
 */
export function spriteFrame(img: Pixels, caption: Rect, colW: number): { x0: number; x1: number; y: number } | null {
  const mid = cx(caption)
  let best: { x0: number; x1: number; y: number } | null = null
  for (let y = Math.round(caption.y1 - colW * 0.05); y <= Math.round(caption.y1 + colW * 0.15); y++) {
    if (y < 0 || y >= img.height) continue
    let run = 0
    for (let x = Math.round(mid - colW * 0.4); x <= Math.round(mid + colW * 0.4); x++) {
      run = x >= 0 && x < img.width && isFrameLine(rgb(img, x, y)) ? run + 1 : 0
      if (run && (!best || run > best.x1 - best.x0 + 1)) best = { x0: x - run + 1, x1: x, y }
    }
  }
  // The button is 66px of a cell of about 100.
  return best && best.x1 - best.x0 + 1 >= colW * 0.4 ? best : null
}

/**
 * Whether a badge fills the frame's top `side` corner: a 20px image anchored 1px inside the
 * 66px button, drawn as a warm triangle whose legs run along the frame's top line and its side.
 * Its top row and outer column are warm, and nothing past its diagonal is (a sprite that happens
 * to be orange is not shaped like that).
 */
export function cornerBadge(img: Pixels, frame: { x0: number; x1: number; y: number }, side: 'left' | 'right'): boolean {
  const leg = Math.max(6, Math.round((frame.x1 - frame.x0 + 1) * 0.25))
  return badgeAt(img, side === 'left' ? frame.x0 + 1 : frame.x1 - 1, frame.y + 1, side, leg)
}

/**
 * Whether a badge's triangle has its outer top corner at (x0, y0), its legs `leg` long, running
 * inwards (right for a left badge, left for a right one) and down.
 */
function badgeAt(img: Pixels, x0: number, y0: number, side: 'left' | 'right', leg: number): boolean {
  const at = (dx: number, dy: number) => {
    const x = Math.round(side === 'left' ? x0 + dx : x0 - dx)
    const y = Math.round(y0 + dy)
    return x >= 0 && y >= 0 && x < img.width && y < img.height && isWarm(rgb(img, x, y))
  }
  let top = 0
  let outer = 0
  for (let i = 0; i < leg; i++) {
    if (at(i, 0) || at(i, 1)) top++
    if (at(0, i) || at(1, i)) outer++
  }
  let beyond = 0
  let band = 0
  for (let dy = 0; dy < leg * 2; dy++)
    for (let dx = 0; dx < leg * 2; dx++) {
      const d = dx + dy
      if (d < leg + 3 || d > leg * 2) continue
      band++
      if (at(dx, dy)) beyond++
    }
  return top >= leg * 0.7 && outer >= leg * 0.5 && beyond <= band * 0.2
}

type PixelKind = 'fill' | 'empty' | 'other'
function pixelKind([r, g, b]: [number, number, number]): PixelKind {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  if (mx - mn > 70 && mx > 110) return 'fill'
  if (mx < 50) return 'empty'
  return 'other'
}

/**
 * `fill`: how far along the whole bar is filled (0-1). `segments`: each stage's segment, filled
 * how far (0-1). `complete`: drawn green, the client's sign that every stage is done.
 */
type Bar = Rect & { fill: number; segments: number[]; complete: boolean }

/**
 * The kill bar inside `area`: the rows where most pixels are bar (coloured fill or the dark empty
 * part) and how far along the fill reaches (0-1).
 */
export function findBar(img: Pixels, area: Rect): Bar | null {
  const a = clampRect(img, area)
  const width = a.x1 - a.x0 + 1
  const barRows: number[] = []
  for (let y = a.y0; y <= a.y1; y++) {
    let n = 0
    for (let x = a.x0; x <= a.x1; x++) if (pixelKind(rgb(img, x, y)) !== 'other') n++
    if (n > width * 0.6) barRows.push(y)
  }
  if (barRows.length < 3) return null
  // The longest run of bar rows.
  let best = [barRows[0]!, barRows[0]!]
  let run = [barRows[0]!, barRows[0]!]
  for (const y of barRows.slice(1)) {
    run = y === run[1]! + 1 ? [run[0]!, y] : [y, y]
    if (run[1]! - run[0]! > best[1]! - best[0]!) best = run
  }
  const [y0, y1] = best as [number, number]
  const H = y1 - y0 + 1
  const cols: PixelKind[] = []
  for (let x = a.x0; x <= a.x1; x++) {
    let fill = 0
    let empty = 0
    for (let y = y0; y <= y1; y++) {
      const k = pixelKind(rgb(img, x, y))
      if (k === 'fill') fill++
      else if (k === 'empty') empty++
    }
    cols.push(fill > H * 0.4 ? 'fill' : empty > H * 0.4 ? 'empty' : 'other')
  }
  // The bar is the biggest stretch of bar columns; the digits and segment lines break it for a
  // column or two, a card's edge sits apart from it.
  const gap = Math.max(4, Math.round(H * 0.4))
  let first = -1
  let last = -1
  let start = -1
  let end = -1
  let count = 0
  let bestCount = 0
  let others = 0
  for (let i = 0; i <= cols.length; i++) {
    const k = cols[i]
    if (k && k !== 'other') {
      if (start < 0 || others >= gap) {
        start = i
        count = 0
      }
      end = i
      count++
      others = 0
      if (count > bestCount) [bestCount, first, last] = [count, start, end]
    } else others++
  }
  if (first < 0 || last - first < 10) return null
  let lastFill = -1
  for (let i = first; i <= last; i++) if (cols[i] === 'fill') lastFill = i
  const fill = lastFill < 0 ? 0 : (lastFill - first + 1) / (last - first + 1)
  // The client draws three progress bars side by side (CreatureUnlockProgress), one per stage,
  // each filling from its stage's start to its end: thirds of the span, 1px apart.
  const n = last - first + 1
  const segments = [0, 1, 2].map((i) => {
    const s = first + Math.round((i * n) / 3)
    const e = first + Math.round(((i + 1) * n) / 3) - 1
    let lf = -1
    for (let k = s; k <= e; k++) if (cols[k] === 'fill') lf = k
    return lf < 0 ? 0 : (lf - s + 1) / (e - s + 1)
  })
  // In progress the fill is orange; once every stage is done the client swaps it for green.
  let green = 0
  let orange = 0
  for (let x = a.x0 + first; x <= a.x0 + last; x++)
    for (let y = y0; y <= y1; y++) {
      const c = rgb(img, x, y)
      if (pixelKind(c) !== 'fill') continue
      if (c[1] > c[0]) green++
      else orange++
    }
  const complete = green > orange && segments.every((f) => f >= SEGMENT_FULL)
  return { x0: a.x0 + first, x1: a.x0 + last, y0, y1, fill, segments, complete }
}

/**
 * A segment counts as full from this far along: its fill stops 1px inside its frame and the 1px
 * gap to the next one, which a downscaled screenshot widens a little.
 */
const SEGMENT_FULL = 0.85

/** Stages a bar shows done (0-3): segments filled to their end, or followed by a filling one. */
function fullSegments(bar: Bar): number {
  if (bar.complete) return 3
  let n = 0
  while (n < 3 && (bar.segments[n]! >= SEGMENT_FULL || (n < 2 && bar.segments[n + 1]! > 0))) n++
  // Orange: the last stage isn't done, however full it looks.
  return Math.min(n, 2)
}

/** The step a bar shows, or null when nothing was killed. */
export function stepFromBar(metric: MonsterMetric, bar: Bar): number | null {
  if (bar.fill <= 0) return null
  const full = fullSegments(bar)
  return metric === 'bestiary' ? full + 1 : full
}

/**
 * The kills a bar's fill allows, from how far its stage's segment is filled (each segment runs
 * from one threshold to the next). Null when the thresholds aren't known.
 */
export function killsRangeFromBar(catalog: Catalog, metric: MonsterMetric, key: string, bar: Bar): [number, number] | null {
  const t = killThresholds(catalog, metric, key)
  if (!t) return null
  const full = fullSegments(bar)
  if (full >= 3) return [t[2], Infinity]
  const from = [0, ...t][full]!
  const to = t[full]!
  // A pixel or two either way, plus the frame's inset.
  const segPx = Math.max(1, (bar.x1 - bar.x0 + 1) / 3)
  const slack = 2.5 / segPx + 0.05
  const f = bar.segments[full]!
  return [Math.max(from, Math.floor(from + (f - slack) * (to - from))), Math.min(to - 1, Math.ceil(from + (f + slack) * (to - from)))]
}

/** A read kill count, kept only when it agrees with the step the bar shows. */
export function killsFitStep(catalog: Catalog, metric: MonsterMetric, key: string, step: number, kills: number): boolean {
  if (!Number.isFinite(kills) || kills <= 0) return false
  const t = killThresholds(catalog, metric, key)
  if (!t) return true
  return (metric === 'bestiary' ? bestiaryStepFromKills(kills, t) : bossStepFromKills(kills, t)) === step
}

/**
 * The stars under a Bosstiary card's bar (BosstiaryUnlockProgress): one, two and three stars
 * centred under each third, bronze, silver and gold once that stage is done, near black before.
 * The number of lit thirds, or null when none is lit (or they don't read as a run from the left).
 */
export function bossStars(img: Pixels, bar: Bar): number | null {
  const barH = bar.y1 - bar.y0 + 1
  const third = (bar.x1 - bar.x0 + 1) / 3
  const lit = [0, 1, 2].map((i) => {
    // Stars are 9x10, 2px under the bar (14px tall): within a bar's height below it.
    const r = clampRect(img, {
      x0: bar.x0 + third * i + third * 0.1,
      x1: bar.x0 + third * (i + 1) - third * 0.1,
      y0: bar.y1 + 1,
      y1: bar.y1 + barH,
    })
    let n = 0
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (Math.max(...rgb(img, x, y)) >= 150) n++
    // A lit star has about 20 such pixels at full size; a dark one none.
    return n >= Math.max(3, (barH / 14) ** 2 * 6)
  })
  const n = lit.filter(Boolean).length
  if (!n || lit.some((l, i) => l !== i < n)) return null
  return n
}

// ---- pages --------------------------------------------------------------------------------------

/** "n / 3" under a class-page monster; OCR reads the thin slash as 7, 1, l or I at times. */
const PROGRESS = /^([0-3])\s*[/71lI|]?\s*7?3$/

/**
 * Which Cyclopedia tab is open (see `TABS`), from the tab bar alone: each tab but the open one is
 * a raised square with a light bevel down its left edge; the open one is wider, with none. Null
 * when no tab reads clearly (not a page cut from the window).
 */
export function activeTab(img: Pixels): number | null {
  const s = img.width / PAGE.w
  const rows: number[] = []
  for (let y = Math.round(3 * s); y <= Math.round((TABS.h - 4) * s); y++) rows.push(y)
  // How bright a column is down nearly all the tab bar (a bevel is; an icon or caption isn't).
  const column = (x: number) => {
    const xi = Math.round(x)
    if (xi < 0 || xi >= img.width) return 0
    const v = rows.map((y) => Math.max(...rgb(img, xi, y))).sort((a, b) => a - b)
    return v[Math.floor(v.length * 0.15)]!
  }
  // The brightest of the columns a pixel or so either side (positions round differently).
  const near = (x: number) => Math.max(column(x - s), column(x), column(x + s))
  const bg = median(rows.length ? Array.from({ length: 40 }, (_, k) => column((TABS.x + 10 + k * 16) * s)) : [])
  const light = (x: number) => near(x) >= bg + 25
  // Every place a bevel can be: tab k's left edge when the open tab is after it, or 166 further
  // (the open tab's extra width) when it's before. Tab i open: those before it and after it, only.
  const left = (k: number) => TABS.x + 1 + k * TABS.pitch
  const spots = new Map<number, boolean>()
  for (let k = 0; k < TABS.count; k++)
    for (const x of [left(k), left(k) + TABS.active - TABS.pitch]) if (x < CONTENT.w) spots.set(x, light(x * s))
  let best: number | null = null
  let bestScore = -Infinity
  let second = -Infinity
  for (let i = 0; i < TABS.count; i++) {
    const expected = new Set<number>()
    for (let k = 0; k < i; k++) expected.add(left(k))
    for (let k = i + 1; k < TABS.count; k++) expected.add(left(k) + TABS.active - TABS.pitch)
    let score = 0
    for (const [x, lit] of spots) score += lit === expected.has(x) ? 1 : -1
    if (score > bestScore) [second, bestScore, best] = [bestScore, score, i]
    else if (score > second) second = score
  }
  // Tab i and its neighbours differ at two spots: a clear reading wins by both.
  return best != null && bestScore - second >= 3 ? best : null
}

export function scanPage(catalog: Catalog, words: OcrWord[], img: Pixels): PageScan {
  const good = words.filter((w) => w.text.trim() && w.conf > 20).map((w) => ({ ...w, text: w.text.trim() }))
  const has = (re: RegExp) => good.some((w) => re.test(w.text))
  const h = median(good.filter(isWord).map((w) => w.y1 - w.y0)) || 10
  const empty = (kind: PageKind): PageScan => ({ kind, findings: [], skipped: [], pendingKills: [] })

  // The open tab, from the tab bar's shape: certain where OCR of its title isn't ("B osstiary").
  const tab = activeTab(img)
  if (tab === TAB.bosstiary) return bosstiaryPage(catalog, good, img)
  if (tab != null && tab !== TAB.monsters) return empty('unknown')
  // Not a page cut from the window (or its tab bar unclear): by its words.
  if (tab == null && (has(/^B?osstiary$/i) || (has(/^Track$/i) && has(/^Total$/i)))) return bosstiaryPage(catalog, good, img)
  if (has(/^Known:?$/i)) return empty('bestiaryOverview')
  if (has(/^Location/i) && has(/^Kills$/i)) return monsterPage(catalog, good, img, h)
  if (has(/^Bestiary$/i) || good.some((w) => PROGRESS.test(w.text))) return bestiaryClassPage(catalog, good, img, h)
  return empty('unknown')
}

/**
 * The tab bar's "Bestiary" label, at the top of the window: content starts under it. Not the
 * "Bestiary Tracker" button at the bottom, which OCR can read when it misses the tab's label.
 */
function tabHeader(words: OcrWord[], img: Pixels): OcrWord | undefined {
  return words.filter((w) => /^Bestiary$/i.test(w.text) && w.y1 < img.height * 0.2).sort((a, b) => a.y0 - b.y0)[0]
}

const HEADER_WORDS = /^(Bestiary|Bosstiary|Cyclopedia|Type|to|search|Search|Back|Close|Tracker|Total|Kills|Track|Filter|Prowess|Expertise|Mastery|Bane|Archfoe|Nemesis|No|Few)$/i

/**
 * The class page's grid, found from its sprite buttons (MonstersDialog's monstersSummaryComponent,
 * in the client's pixels; see MONSTER_GRID): cells 132 wide and 125 tall, 5 across and 3 down, each with a 66px
 * button whose light top edge is easy to find. Buttons are the light lines with another of their
 * own length two lengths to the side (132 = 2 x 66): no other line on the page repeats like that.
 */
type SpriteGrid = {
  /** Screenshot pixels per client pixel. */
  s: number
  /** The buttons whose top edge was seen. A badge on a button's corner breaks its edge. */
  buttons: { slot: number; x0: number; x1: number; y: number }[]
  /** Where slot 0's button is, and the cells' pitch: to place buttons that weren't seen. */
  x0: number
  y0: number
  pitch: number
  len: number
}

/** A button's light top edge: a pixel short of its width (the corner is the dark bevel's). */
const BUTTON_EDGE = MONSTER_GRID.button - 1

export function spriteGrid(img: Pixels): SpriteGrid | null {
  const runs: { y: number; x0: number; len: number }[] = []
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; ) {
      if (!isFrameLine(rgb(img, x, y))) {
        x++
        continue
      }
      const s = x
      while (x < img.width && isFrameLine(rgb(img, x, y))) x++
      if (x - s >= 20) runs.push({ y, x0: s, len: x - s })
    }
  const sameLen = (a: number, b: number) => Math.abs(a - b) <= Math.max(2, a * 0.06)
  // Runs with a twin two lengths to the side, on the same line: the pitch between them.
  // (The cells' own frames repeat too, but each has a twin right beside it; buttons don't.)
  const paired = runs
    .map((r) => {
      const level = runs.filter((o) => o !== r && Math.abs(o.y - r.y) <= 2 && sameLen(o.len, r.len))
      if (level.some((o) => Math.abs(o.x0 - r.x0) > r.len * 0.5 && Math.abs(o.x0 - r.x0) < r.len * 1.5)) return null
      const twin = level.find((o) => Math.abs(Math.abs(o.x0 - r.x0) - r.len * 2) <= Math.max(3, r.len * 0.05))
      return twin ? { ...r, pitch: Math.abs(twin.x0 - r.x0) } : null
    })
    .filter((r): r is { y: number; x0: number; len: number; pitch: number } => !!r)
  if (paired.length < 2) {
    // A page with one monster has no twin: find its button where the first one sits.
    const s = img.width / PAGE.w
    const near = (a: number, b: number) => Math.abs(a - b) <= 4 * s + 3
    const r = runs.find((r) => near(r.x0, MONSTER_GRID.x * s) && near(r.y, MONSTER_GRID.y * s) && sameLen(r.len, BUTTON_EDGE * s))
    if (!r) return null
    return { s, buttons: [{ slot: 0, x0: r.x0, x1: r.x0 + r.len - 1, y: r.y }], x0: r.x0, y0: r.y, pitch: MONSTER_GRID.pitchX * s, len: r.len }
  }
  // The most common such length is the buttons'.
  const len = median(paired.map((r) => r.len))
  const tops = paired.filter((r) => sameLen(r.len, len))
  const pitch = median(tops.map((r) => r.pitch))
  const s = pitch / MONSTER_GRID.pitchX
  // A button's edge can be thicker than a pixel: keep each button's top row.
  const uniq: typeof runs = []
  for (const r of runs.filter((r) => sameLen(r.len, len)).sort((a, b) => a.y - b.y))
    if (!uniq.some((u) => Math.abs(u.x0 - r.x0) <= 3 && Math.abs(u.y - r.y) <= 3 * s + 2)) uniq.push(r)
  // Only lines on the grid the paired ones set out.
  const X0 = Math.min(...tops.map((r) => r.x0))
  const Y0 = Math.min(...tops.map((r) => r.y))
  const buttons: SpriteGrid['buttons'] = []
  for (const r of uniq) {
    const col = (r.x0 - X0) / pitch
    const row = (r.y - Y0) / (MONSTER_GRID.pitchY * s)
    if (col < -0.05 || row < -0.05 || Math.abs(col - Math.round(col)) > 0.06 || Math.abs(row - Math.round(row)) > 0.06) continue
    if (Math.round(col) > 4 || Math.round(row) > 2) continue
    const slot = Math.round(row) * 5 + Math.round(col)
    if (!buttons.some((b) => b.slot === slot)) buttons.push({ slot, x0: r.x0, x1: r.x0 + r.len - 1, y: r.y })
  }
  return buttons.length >= 2 ? { s, buttons: buttons.sort((a, b) => a.slot - b.slot), x0: X0, y0: Y0, pitch, len } : null
}

/**
 * A class page read by its grid: each button's caption is the cell's top 17px above it, its "n / 3"
 * (or green check) 5px below it, its badges on its corners. Nothing depends on where OCR put words
 * beyond which of those boxes they fall in.
 */
function gridClassPage(catalog: Catalog, words: OcrWord[], img: Pixels, grid: SpriteGrid): PageScan {
  const scan: PageScan = { kind: 'bestiaryClass', findings: [], skipped: [], pendingKills: [], pendingSteps: [] }
  const { s } = grid
  const inside = (w: Rect, r: Rect) => cx(w) >= r.x0 && cx(w) <= r.x1 && cy(w) >= r.y0 && cy(w) <= r.y1
  const captionOf = (b: { x0: number; x1: number; y: number }) => {
    const mid = (b.x0 + b.x1) / 2
    // The cell's frame starts 19 above the button; its caption bar is its first 17.
    return { x0: mid - 63 * s, x1: mid + 63 * s, y0: b.y - 20 * s, y1: b.y - 1 }
  }
  const wordsIn = (r: Rect) => words.filter((w) => inside(w, r) && /[A-Za-z]{2}/.test(w.text))
  // Buttons not seen (a badge on the corner breaks the edge): placed by the grid, when a later
  // button was seen or a caption is there.
  const last = Math.max(...grid.buttons.map((b) => b.slot))
  const buttons = [...grid.buttons]
  for (let slot = 0; slot < MONSTER_GRID.cols * MONSTER_GRID.rows; slot++) {
    if (buttons.some((b) => b.slot === slot)) continue
    const x0 = grid.x0 + (slot % MONSTER_GRID.cols) * grid.pitch
    const b = { slot, x0, x1: x0 + grid.len - 1, y: grid.y0 + Math.floor(slot / MONSTER_GRID.cols) * MONSTER_GRID.pitchY * s }
    if (slot < last || wordsIn(captionOf(b)).length) buttons.push(b)
  }
  buttons.sort((a, b) => a.slot - b.slot)
  const cells = buttons.map((b) => {
    const mid = (b.x0 + b.x1) / 2
    const caption = captionOf(b)
    const label = { x0: mid - 30 * s, x1: mid + 30 * s, y0: b.y + 69 * s, y1: b.y + 85 * s }
    const text = wordsIn(caption)
      .sort((a, b) => a.x0 - b.x0)
      .map((w) => w.text)
      .join(' ')
    const progress = words.find((w) => inside(w, label) && (PROGRESS.test(w.text) || w.text === '?'))
    return { ...b, text, label, progress }
  })
  const unknown = (text: string) => /^unknown$/i.test(text)
  scan.named = cells.filter((c) => c.text && !unknown(c.text)).length

  const cls = majority(cells.map((c) => {
    const key = matchName(catalog, 'bestiary', c.text)
    if (key) return catalog.index.bestiary.get(key)?.class ?? null
    // A name cut short ("Wafer Paper But..."), when it's all the page has: the class its monsters share.
    if (!c.text || unknown(c.text) || !/(\.{2,}|…)\s*$/.test(c.text)) return null
    const classes = new Set(catalog.bestiary.filter((e) => captionQuality(e.name, c.text) === 2).map((e) => e.class))
    return classes.size === 1 ? [...classes][0]! : null
  }))
  if (!cls) return scan
  const order = catalog.bestiary.filter((e) => e.class === cls).sort((a, b) => raceOf(a) - raceOf(b) || a.name.localeCompare(b.name))
  const place = alignCells(cells.map((c) => (c.text && !unknown(c.text) ? c.text : null)), cells.map((c) => c.slot), order.map((e) => e.name))
  // Nothing on the page fits the class's order: don't guess.
  if (!place) return scan
  const fits = (j: number) => captionQuality(order[place[j]!]!.name, cells[j]!.text) > 0
  for (const [j, c] of cells.entries()) {
    const entry = order[place[j]!]
    // The grid says which monster a cell is; a garbled caption ("Juara") doesn't change that,
    // one that reads as another monster does.
    const other = c.text && !unknown(c.text) && !fits(j) ? matchName(catalog, 'bestiary', c.text) : null
    if (!entry || (other && other !== entry.key)) {
      if (c.text && !unknown(c.text)) scan.skipped.push(c.text)
      continue
    }
    // Never killed: nothing to read.
    if (unknown(c.text) || c.progress?.text === '?') continue
    const finding: Omit<ScanFinding, 'step'> = { metric: 'bestiary', key: entry.key, name: entry.name }
    if (cornerBadge(img, c, 'left')) finding.animus = true
    if (cornerBadge(img, c, 'right')) finding.echo = true
    if (c.progress) scan.findings.push({ ...finding, step: Number(PROGRESS.exec(c.progress.text)![1]) + 1 })
    // The check (12x9) takes the label's place.
    else if (greenPixels(img, c.label) >= Math.max(4, 12 * s * s)) scan.findings.push({ ...finding, step: 4 })
    else scan.pendingSteps!.push({ finding, rect: c.label })
  }
  return scan
}

function bestiaryClassPage(catalog: Catalog, words: OcrWord[], img: Pixels, h: number): PageScan {
  const grid = spriteGrid(img)
  if (grid) return gridClassPage(catalog, words, img, grid)
  const scan: PageScan = { kind: 'bestiaryClass', findings: [], skipped: [], pendingKills: [], pendingSteps: [] }
  const header = tabHeader(words, img)
  // Captions are small and grey; take less sure words too, the class order checks them.
  const names = words.filter(
    (w) => w.conf >= 40 && /^[A-Za-z'’().,…-]{2,}$/.test(w.text) && !HEADER_WORDS.test(w.text) && (!header || w.y0 > header.y1),
  )
  const progress = words.filter((w) => PROGRESS.test(w.text) || w.text === '?')
  const bestiary = catalog.bestiary

  // Caption cells: "Unknown", or text that can be some monster's (whole or cut short), on rows
  // where some caption is a monster's whole name (rows of sprite scraps have none).
  const cells: Cell[] = []
  for (const row of rows(names, h)) {
    const inRow = cellsOf(row, h)
    const named = inRow.some((c) => /^unknown$/i.test(c.text) || matchName(catalog, 'bestiary', c.text))
    if (!named) continue
    for (const c of inRow)
      if (
        /^unknown$/i.test(c.text) ||
        matchName(catalog, 'bestiary', c.text) ||
        (normalizeLookup(c.text).length >= 4 && bestiary.some((e) => captionFits(e.name, c.text)))
      )
        cells.push(c)
  }
  if (!cells.length) return scan

  // The grid: caption rows and columns, and each cell's slot in reading order.
  const rowYs: number[] = []
  for (const y of cells.map(cy).sort((a, b) => a - b)) if (!rowYs.length || y - rowYs.at(-1)! > h) rowYs.push(y)
  const rowH = median(rowYs.slice(1).map((y, i) => y - rowYs[i]!)) || h * 10
  const colGaps: number[] = []
  for (const y of rowYs) {
    const inRow = cells.filter((c) => Math.abs(cy(c) - y) <= h).sort((a, b) => cx(a) - cx(b))
    inRow.slice(1).forEach((c, i) => colGaps.push(cx(c) - cx(inRow[i]!)))
  }
  const colW = median(colGaps.filter((g) => g > h * 3)) || h * 11
  const left = Math.min(...cells.map(cx))
  const placed = cells.map((c) => ({
    cell: c,
    row: rowYs.findIndex((y) => Math.abs(cy(c) - y) <= h),
    col: Math.round((cx(c) - left) / colW),
  }))
  const cols = Math.max(...placed.map((p) => p.col)) + 1
  const slotted: { cell: Cell; slot: number; byPlace?: true }[] = placed.map((p) => ({ cell: p.cell, slot: p.row * cols + p.col }))

  // The client lists a class by race id. Find which run of the class this page shows: the offset
  // where the most captions fit their monster.
  const cls = majority(cells.map((c) => {
    const key = matchName(catalog, 'bestiary', c.text)
    return key ? (catalog.index.bestiary.get(key)?.class ?? null) : null
  }))
  if (!cls) return scan
  const order = bestiary.filter((e) => e.class === cls).sort((a, b) => raceOf(a) - raceOf(b) || a.name.localeCompare(b.name))
  const unknown = (c: Cell) => /^unknown$/i.test(c.text)
  let offset = 0
  let bestScore = -Infinity
  for (let k = 0; k < order.length; k++) {
    let score = 0
    for (const { cell, slot } of slotted) {
      const e = order[k + slot]
      if (!e) score -= 1
      else if (!unknown(cell)) score += captionFits(e.name, cell.text) ? 1 : -1
    }
    if (score > bestScore) [offset, bestScore] = [k, score]
  }

  // Slots whose caption OCR missed altogether: the monster there is the class's next in order.
  const capH = median(cells.map((c) => c.y1 - c.y0)) || h
  for (let row = 0; row < rowYs.length; row++)
    for (let col = 0; col < cols; col++) {
      const slot = row * cols + col
      if (slotted.some((x) => x.slot === slot) || !order[offset + slot]) continue
      const x = left + col * colW
      const y = rowYs[row]!
      const width = colW * 0.6
      slotted.push({ cell: { text: '', x0: x - width / 2, x1: x + width / 2, y0: y - capH / 2, y1: y + capH / 2 }, slot, byPlace: true })
    }

  for (const { cell, slot, byPlace } of slotted.sort((a, b) => a.slot - b.slot)) {
    const entry = order[offset + slot]
    if (!entry || (!byPlace && !unknown(cell) && !captionFits(entry.name, cell.text))) {
      if (!unknown(cell)) scan.skipped.push(cell.text)
      continue
    }
    // The label sits in the lower part of the cell, under the sprite (whose scraps OCR can misread).
    const below = progress.find((p) => Math.abs(cx(p) - cx(cell)) < colW / 2 && p.y0 > cell.y1 + rowH * 0.45 && p.y0 < cell.y1 + rowH * 0.9)
    // Never killed: nothing to read.
    if (below?.text === '?' || unknown(cell)) continue
    const finding: Omit<ScanFinding, 'step'> = { metric: 'bestiary', key: entry.key, name: entry.name }
    const frame = spriteFrame(img, cell, colW)
    if (frame && cornerBadge(img, frame, 'left')) finding.animus = true
    if (frame && cornerBadge(img, frame, 'right')) finding.echo = true
    if (below) {
      scan.findings.push({ ...finding, step: Number(PROGRESS.exec(below.text)![1]) + 1 })
      continue
    }
    const check = { x0: cx(cell) - colW * 0.3, x1: cx(cell) + colW * 0.3, y0: cell.y1 + rowH * 0.55, y1: cell.y1 + rowH * 0.85 }
    if (greenPixels(img, check) >= Math.max(4, h * 0.6)) scan.findings.push({ ...finding, step: 4 })
    // Just the label's line: icons can sit under it (a gem for a monster's occurrence).
    else scan.pendingSteps!.push({ finding, rect: { ...check, x0: cx(cell) - colW * 0.2, x1: cx(cell) + colW * 0.2, y1: cell.y1 + rowH * 0.76 } })
  }
  return scan
}

/** A second read of a missed "n / 3" (digits-only OCR of its spot): the step, or null. */
export function stepFromLabel(text: string): number | null {
  const t = text.replace(/\s+/g, '')
  if (t === '?') return null
  const m = PROGRESS.exec(t)
  return m ? Number(m[1]) + 1 : null
}

function majority<T>(xs: (T | null)[]): T | null {
  const n = new Map<T, number>()
  for (const x of xs) if (x != null) n.set(x, (n.get(x) ?? 0) + 1)
  let best: T | null = null
  let bestN = 0
  for (const [x, c] of n) if (c > bestN) [best, bestN] = [x, c]
  return best
}

/** "Total" words with "Kills" right after them: one per kill bar. */
function totalKillsLabels(words: OcrWord[], h: number): Rect[] {
  return words
    .filter((w) => /^Total$/i.test(w.text))
    .map((w) => {
      // "Kills" can read short ("K").
      const kills = words.find((k) => /^K(ills)?$/i.test(k.text) && Math.abs(cy(k) - cy(w)) < h * 0.5 && k.x0 > w.x1 && k.x0 - w.x1 < h * 2)
      return kills ? { x0: w.x0, y0: Math.min(w.y0, kills.y0), x1: kills.x1, y1: Math.max(w.y1, kills.y1) } : null
    })
    .filter((r): r is Rect => !!r)
}

function monsterPage(catalog: Catalog, words: OcrWord[], img: Pixels, h: number): PageScan {
  const scan: PageScan = { kind: 'monster', findings: [], skipped: [], pendingKills: [] }
  const label = totalKillsLabels(words, h)[0]
  if (!label) return scan
  const header = tabHeader(words, img)
  // The monster's name is the line between the tab bar and "Total Kills".
  const nameWords = words.filter((w) => isWord(w) && !HEADER_WORDS.test(w.text) && w.y1 <= label.y0 + 1 && (!header || w.y0 > header.y1))
  const nameRow = rows(nameWords, h).at(-1)
  const name = nameRow?.map((w) => w.text).join(' ') ?? ''
  const key = matchName(catalog, 'bestiary', name)
  const w = label.x1 - label.x0
  const bar = findBar(img, { x0: label.x0 - w * 1.2, x1: label.x1 + w * 1.2, y0: label.y1, y1: label.y1 + h * 2.5 })
  if (!key || !bar) {
    if (name) scan.skipped.push(name)
    return scan
  }
  const step = stepFromBar('bestiary', bar)
  if (step == null) return scan
  const finding: ScanFinding = { metric: 'bestiary', key, name: catalog.index.bestiary.get(key)!.name, step }
  const badges = detailBadges(img, label, bar)
  if (badges.animus) finding.animus = true
  if (badges.echo) finding.echo = true
  scan.findings.push(finding)
  scan.pendingKills.push({ finding: 0, rect: bar })
  return scan
}

/**
 * The Animus Mastery and Echo Warden badges on a monster's page, placed from its kill bar by the
 * client's layout (MonstersDialog's singleMonsterComponent, in its pixels): the bar is the middle
 * column's width (190), which starts 10 right of the 128px sprite; the sprite sits 5 inside the
 * frame and 5 under its 17px caption. The soul core badge is at the frame's top left under the
 * caption (2 inside the border), the charm one ends at the sprite's right edge. Both are 20px.
 */
export function detailBadges(img: Pixels, label: Rect, bar: Rect): { animus: boolean; echo: boolean } {
  const s = (bar.x1 - bar.x0 + 1) / 190
  const spriteRight = bar.x0 - 10 * s
  const spriteLeft = spriteRight - 128 * s
  const leg = Math.max(6, Math.round(16 * s))
  // The column's top is the "Total Kills" text's box, a few pixels above its letters.
  const top = label.y0 - 3 * s - 5 * s
  const near = (x: number, side: 'left' | 'right') => {
    for (let dy = -Math.ceil(4 * s); dy <= Math.ceil(4 * s); dy++)
      for (let dx = -Math.ceil(2 * s); dx <= Math.ceil(2 * s); dx++) if (badgeAt(img, x + dx, top + dy, side, leg)) return true
    return false
  }
  return { animus: near(spriteLeft - 3 * s, 'left'), echo: near(spriteRight - 1, 'right') }
}

/**
 * The boss a card's caption names. Best first: the whole name (allowing OCR slips, or cut short
 * with dots); its last words, when OCR dropped the first ("The Crimson Cu..." of "Ayana the
 * Crimson Curse"); its first words, without dots ("Tentugly" of "Tentugly's Head", "Grand Commander
 * So"); then, with leading words of the caption dropped as scraps, a longer name's last words
 * ("Near Gate Guardian" of "Lizard Gate Guardian").
 * Among equals, the first alphabetically after the card before (`after`): cards are in
 * alphabetical order, which tells apart names the client cuts alike ("Izcandar Champion Of...").
 */
function bossByCaption(catalog: Catalog, caption: string, after: string | null): string | null {
  const tier = (name: string, cap: string): number => {
    const q = captionQuality(name, cap)
    if (q === 2) return 4
    const words = name.split(/\s+/)
    if (words.some((_, k) => k > 0 && captionQuality(words.slice(k).join(' '), cap) === 2)) return 3
    return q === 1 ? 2 : 0
  }
  const capWords = caption.trim().split(/\s+/)
  for (let drop = 0; drop < capWords.length; drop++) {
    const cap = capWords.slice(drop).join(' ')
    if (normalizeLookup(cap).length < 5) break
    let best = 0
    let found: Catalog['bosstiary'] = []
    for (const e of catalog.bosstiary) {
      const t = tier(e.name, cap)
      // Dropped words stand for a longer name's first ones, never for a name of their own
      // ("Ascending Ferumbras" isn't Ferumbras).
      if (drop && t !== 3) continue
      if (t > best) [best, found] = [t, [e]]
      else if (t && t === best) found.push(e)
    }
    if (!found.length) continue
    if (found.length === 1) return found[0]!.key
    const byName = found.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
    const next = after ? byName.find((e) => e.name.localeCompare(after, 'en', { sensitivity: 'base' }) > 0) : byName[0]
    return next?.key ?? null
  }
  return null
}

/** The boss a card's caption names (see `bossByCaption`), or null. */
export function bossFromCaption(catalog: Catalog, caption: string, after: string | null): string | null {
  return matchName(catalog, 'bosstiary', caption) ?? bossByCaption(catalog, caption, after)
}

/**
 * A bosstiary page, read card by card where the layout puts them (`BOSS_GRID`): each card's title
 * is its boss's name (or "?" with no kills), its bar the kills, the stars under it the stage. A
 * place with no bar has no card (the last page's end).
 */
function bosstiaryPage(catalog: Catalog, words: OcrWord[], img: Pixels): PageScan {
  const scan: PageScan = { kind: 'bosstiary', findings: [], skipped: [], pendingKills: [], pendingNames: [] }
  const s = img.width / PAGE.w
  const inside = (w: Rect, r: Rect) => cx(w) >= r.x0 && cx(w) <= r.x1 && cy(w) >= r.y0 && cy(w) <= r.y1
  const cards: { text: string; caption: Rect; bar: Bar; titled: boolean }[] = []
  for (let i = 0; i < BOSS_GRID.cols * BOSS_GRID.rows; i++) {
    const card = bossCard(s, i)
    // The bar, give or take a few pixels of rounding.
    const { bar: b } = BOSS_GRID
    const bar = findBar(img, inCard(s, card, { x: b.x - 3, y: b.y - 4, w: b.w + 6, h: b.h + 8 }))
    if (!bar) continue
    const caption = inCard(s, card, BOSS_GRID.caption)
    const text = words
      .filter((w) => inside(w, caption) && w.text !== '?')
      .sort((a, b) => a.x0 - b.x0)
      .map((w) => w.text)
      .join(' ')
    // The title's text (grey on the darker title bar) in pixels: a name has many, a "?" few.
    const r = clampRect(img, caption)
    const v: number[] = []
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) v.push(Math.min(...rgb(img, x, y)))
    const bg = median(v)
    const lit = v.filter((x) => x >= bg + 44).length
    cards.push({ text, caption, bar, titled: lit >= 50 * s * s })
  }
  scan.named = cards.filter((c) => /[A-Za-z]{2}/.test(c.text) || c.titled).length

  let after: string | null = null
  for (const { text, caption, bar, titled } of cards) {
    const fromBar = stepFromBar('bosstiary', bar)
    if (!/[A-Za-z]{2}/.test(text)) {
      // A name OCR missed altogether: read its title again.
      if (titled && fromBar != null) scan.pendingNames!.push({ rect: caption, bar, step: bossStars(img, bar) ?? fromBar, after })
      continue
    }
    const key: string | null = bossFromCaption(catalog, text, after)
    if (key) after = catalog.index.bosstiary.get(key)!.name
    if (!key) {
      scan.skipped.push(text)
      continue
    }
    // The stars under the bar say the stage outright; the bar's fill is the fallback.
    if (fromBar == null) continue
    const step = bossStars(img, bar) ?? fromBar
    scan.pendingKills.push({ finding: scan.findings.length, rect: bar })
    scan.findings.push({ metric: 'bosstiary', key, name: catalog.index.bosstiary.get(key)!.name, step })
  }
  return scan
}

// ---- finding the window -------------------------------------------------------------------------

/** How far off the client's center (px, plus 2% of its width) the window may sit. */
const CENTERED_PX = 8
/**
 * The bevel's light grey (max channel). Drawn at 1:1 it's 105-135; a Retina client shared at half
 * size blurs it to 98-140. Shared windows also come through video coding, which bleeds color from
 * the game view into the line (channels up to 40 apart), so it's grey only loosely.
 */
const LIGHT_MIN = 95
const LIGHT_MAX = 140
const LIGHT_SPREAD = 48

/**
 * Whether a frame is the Cyclopedia's size (at some scale): one of other proportions is another
 * dialog. Its light lines stop a pixel short of its far corners (the dark bevel takes them): the
 * window is a pixel wider and taller than they run.
 */
function cyclopediaSized(r: Rect): boolean {
  const s = (r.x1 - r.x0 + 2) / DIALOG.w
  return Math.abs((r.y1 - r.y0 + 2) / s - DIALOG.h) <= DIALOG.h * 0.03
}

/**
 * Where the Cyclopedia window is in a screenshot of the client's window, or null. Client dialogs
 * are framed with a bevel: a light grey line along the top and left edges, darker ones along the
 * bottom and right. The window is where a long light line across meets a long one down, at its
 * top-left corner; it reaches as far as each line runs. (The game view and side panels have no such
 * corner.) Only a window where the client opens it counts: centered across the client and over its
 * middle (the client centers dialogs; above and below may differ by the OS title bar, if captured).
 * A window dragged elsewhere isn't read. The largest such frame wins, short of the whole screen.
 * The window is checked to be the Cyclopedia's size (700 x 538, scaled); returns the page cut from it
 * (`PAGE` in cyclopediaLayout).
 */
export function locateCyclopedia(img: Pixels): Rect | null {
  const { width: W, height: H, data } = img
  const light = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4]!
    const g = data[i * 4 + 1]!
    const b = data[i * 4 + 2]!
    const hi = Math.max(r, g, b)
    light[i] = hi - Math.min(r, g, b) <= LIGHT_SPREAD && hi >= LIGHT_MIN && hi <= LIGHT_MAX ? 1 : 0
  }
  const minW = Math.max(200, W * 0.12)
  const minH = Math.max(150, H * 0.15)
  const across: { y: number; x0: number; x1: number }[] = []
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; ) {
      if (!light[y * W + x]) { x++; continue }
      const s = x
      while (x < W && light[y * W + x]) x++
      if (x - s >= minW) across.push({ y, x0: s, x1: x - 1 })
    }
  const down: { x: number; y0: number; y1: number }[] = []
  for (let x = 0; x < W; x++)
    for (let y = 0; y < H; ) {
      if (!light[y * W + x]) { y++; continue }
      const s = y
      while (y < H && light[y * W + x]) y++
      if (y - s >= minH) down.push({ x, y0: s, y1: y - 1 })
    }
  let best: Rect | null = null
  const area = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0)
  for (const a of across)
    for (const d of down) {
      if (Math.abs(a.x0 - d.x) > 3 || Math.abs(a.y - d.y0) > 3) continue
      const r = { x0: Math.min(a.x0, d.x), y0: Math.min(a.y, d.y0), x1: a.x1, y1: d.y1 }
      if (area(r) > W * H * 0.8) continue
      if (Math.abs(r.x0 + r.x1 - W) / 2 > CENTERED_PX + W * 0.02 || r.y0 > H / 2 || r.y1 < H / 2) continue
      if (!cyclopediaSized(r)) continue
      if (!best || area(r) > area(best)) best = r
    }
  if (!best) return null
  const s = (best.x1 - best.x0 + 2) / DIALOG.w
  return { x0: best.x0 + PAGE.x * s, y0: best.y0 + PAGE.y * s, x1: best.x0 + (PAGE.x + PAGE.w) * s, y1: best.y0 + (PAGE.y + PAGE.h) * s }
}
