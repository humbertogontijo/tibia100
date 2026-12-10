/**
 * Where Crystal Server puts bosses, read from its datapack with patterns:
 *
 * - `spawn`: the world map's spawns (`world-monster.xml`), tile by tile.
 * - `raid`: raid files (`data-global/raids/**.xml`): a `singlespawn`'s tile, or the middle of an
 *   `areaspawn`. Crystal runs rare spawns (The Old Widow, Hirintror…) as raids too.
 * - `lever`: where a BossLever stands (`lever:position(…)`), the way into the boss's room.
 * - `room`: a Lua table naming the boss next to where it appears: BossLever configs
 *   (`boss = { name = "X", position = … }`), the Warzones' `boss = "X", bossResp = …`, and tables like
 *   them (`bossName`, `bossPosition`, `center`…).
 * - `script`: `Game.createMonster("X", <position>)`, the position written in place or held in a
 *   variable or field the same file assigns.
 * - `nearby`: the name in quotes within a few lines of a position. The weakest: it can be a player's
 *   spot, a lever, an exit.
 *
 * Crystal is a community rebuild: these are evidence, not truth.
 */

export const BOSS_KINDS = ['spawn', 'raid', 'lever', 'room', 'script', 'nearby'] as const
export type BossKind = (typeof BOSS_KINDS)[number]
export type Point = [x: number, y: number, z: number]
export type BossPoint = { name: string; pos: Point; kind: BossKind; file: string }

const num = (s: string | undefined) => Number(s)
const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]

/** Every monster in `world-monster.xml` whose name `want` accepts, at its own tile. */
export function readWorldSpawns(xml: string, want: (name: string) => boolean, file: string): BossPoint[] {
  const out: BossPoint[] = []
  for (const block of xml.matchAll(/<monster\s+centerx="(\d+)"\s+centery="(\d+)"\s+centerz="(\d+)"[^>]*>([\s\S]*?)<\/monster>\s*(?=<monster\s+centerx|<\/monsters>)/g)) {
    const [cx, cy, cz] = [num(block[1]), num(block[2]), num(block[3])]
    for (const m of block[4]!.matchAll(/<monster\s[^>]*\/>/g)) {
      const name = attr(m[0], 'name')
      if (!name || !want(name)) continue
      // x and y are offsets from the spawn's center; z is the floor itself.
      out.push({ name, pos: [cx + num(attr(m[0], 'x') ?? '0'), cy + num(attr(m[0], 'y') ?? '0'), num(attr(m[0], 'z') ?? String(cz))], kind: 'spawn', file })
    }
  }
  return out
}

/** A raid file's single spawns, and its area spawns at the area's middle. */
export function readRaid(xml: string, want: (name: string) => boolean, file: string): BossPoint[] {
  const out: BossPoint[] = []
  for (const m of xml.matchAll(/<singlespawn\s[^>]*>/gi)) {
    const name = attr(m[0], 'name')
    if (name && want(name)) out.push({ name, pos: [num(attr(m[0], 'x')), num(attr(m[0], 'y')), num(attr(m[0], 'z'))], kind: 'raid', file })
  }
  for (const m of xml.matchAll(/<areaspawn\s([^>]*)>([\s\S]*?)<\/areaspawn>/gi)) {
    const a = (k: string) => num(attr(m[1]!, k))
    const mid: Point = [Math.round((a('fromx') + a('tox')) / 2), Math.round((a('fromy') + a('toy')) / 2), a('fromz')]
    for (const c of m[2]!.matchAll(/<monster\s[^>]*>/gi)) {
      const name = attr(c[0], 'name')
      if (name && want(name)) out.push({ name, pos: mid, kind: 'raid', file })
    }
  }
  return out.filter((p) => p.pos.every(Number.isFinite))
}

const POSITION = /Position\s*\(\s*(\d{4,5})\s*,\s*(\d{4,5})\s*,\s*(\d{1,2})\s*\)|\{\s*x\s*=\s*(\d{4,5})\s*,\s*y\s*=\s*(\d{4,5})\s*,\s*z\s*=\s*(\d{1,2})\s*\}/

/** The first literal position in `text`. */
export function literalPosition(text: string): Point | null {
  const m = text.match(POSITION)
  if (!m) return null
  return m[1] ? [num(m[1]), num(m[2]), num(m[3])] : [num(m[4]), num(m[5]), num(m[6])]
}

const isMapPoint = ([x, y, z]: Point) => x >= 31000 && x <= 34500 && y >= 30500 && y <= 33500 && z >= 0 && z <= 15

/** Names the file assigns a literal position to (`local p = Position(…)`, `bossPos = {x=…}`), by their last segment. */
function positionVariables(src: string): Map<string, Point> {
  const out = new Map<string, Point>()
  for (const m of src.matchAll(new RegExp(`([A-Za-z_][\\w]*)\\s*=\\s*(?:${POSITION.source})`, 'g'))) {
    const p = literalPosition(m[0].slice(m[0].indexOf('=') + 1))
    if (p && !out.has(m[1]!)) out.set(m[1]!, p)
  }
  return out
}

/** Index of the `{` that opens the innermost table around `at`, or -1. */
function tableStart(src: string, at: number): number {
  let depth = 0
  for (let i = at - 1; i >= 0; i--) {
    const c = src[i]
    if (c === '}') depth++
    else if (c === '{') {
      if (depth === 0) return i
      depth--
    }
  }
  return -1
}

/** The table opening at `start`, with its nested tables blanked out (so only its own fields show). */
function ownFields(src: string, start: number): { own: string; whole: string } {
  let depth = 0
  let own = ''
  for (let i = start; i < src.length; i++) {
    const c = src[i]!
    if (c === '{') depth++
    if (depth === 1 || (depth === 2 && c === '{')) own += c
    else own += depth > 1 ? ' ' : c
    if (c === '}' && --depth === 0) return { own, whole: src.slice(start, i + 1) }
  }
  return { own, whole: src.slice(start) }
}

/** Fields that say where a boss appears, best first. */
const ROOM_FIELDS = ['bossPosition', 'bossPos', 'bossResp', 'bossSpawn', 'position', 'pos', 'centerPos', 'center', 'centerPosition']
const NAME_FIELDS = 'name|boss|bossName|monsterName|monster'

/** The first position field of the table opening at `start` (its own fields, not its inner tables'). */
function inTable(src: string, start: number, vars: Map<string, Point>): Point | null {
  // `own` blanks inner tables but keeps each character's offset, so a field found in it reads from `whole`.
  const { own, whole } = ownFields(src, start)
  for (const key of ROOM_FIELDS) {
    const at = own.search(new RegExp(`(?:^|[{,\\n])\\s*${key}\\s*=`, 'm'))
    if (at < 0) continue
    const value = whole.slice(whole.indexOf('=', at) + 1).match(/^\s*([^\n]*)/)![1]!
    const lit = /^(?:Position\s*\(|\{\s*x\s*=)/.test(value) ? literalPosition(value) : null
    const v = lit ? null : value.match(/^([\w.]+)/)?.[1]?.split('.').pop()
    const p = lit ?? (v ? vars.get(v) : undefined)
    if (p) return p
  }
  return null
}

/** Boss positions a Lua file gives, for the names `want` accepts (lowercased lookup → display name). */
export function readLua(src: string, want: (name: string) => string | undefined, file: string): BossPoint[] {
  const out: BossPoint[] = []
  const vars = positionVariables(src)
  const push = (raw: string, pos: Point | null, kind: BossKind) => {
    const name = want(raw)
    if (name && pos && isMapPoint(pos)) out.push({ name, pos, kind, file })
  }

  // room: `name = "X"` / `boss = "X"` in a table with a position field (or whose parent `boss = {…}`'s does).
  for (const m of src.matchAll(new RegExp(`\\b(?:${NAME_FIELDS})\\s*=\\s*(["'])((?:(?!\\1).)+)\\1`, 'g'))) {
    if (!want(m[2]!)) continue
    const start = tableStart(src, m.index!)
    if (start < 0) continue
    let pos = inTable(src, start, vars)
    // `boss = { name = "X" }, …, bossPosition = …` in the table around it.
    if (!pos) {
      const parent = tableStart(src, start)
      if (parent >= 0) pos = inTable(src, parent, vars)
    }
    push(m[2]!, pos, 'room')
  }

  // lever: `local lever = BossLever(config)` … `lever:position(P)`, for the boss `config` names.
  for (const m of src.matchAll(/([A-Za-z_]\w*)\s*=\s*BossLever\(\s*([A-Za-z_][\w.]*)\s*\)/g)) {
    const at = src.match(new RegExp(`\\b${m[1]}\\s*:\\s*position\\s*\\(\\s*([^\\n]*)`))
    const lever = at ? literalPosition(at[1]!) : null
    const cfg = m[2]!.split('.').pop()!
    const open = src.search(new RegExp(`\\b${cfg}\\s*=\\s*\\{`))
    if (!lever || open < 0) continue
    const { whole } = ownFields(src, src.indexOf('{', open))
    const boss = whole.match(/\bboss\s*=\s*\{[^}]*?\bname\s*=\s*(["'])((?:(?!\1).)+)\1/)
    if (boss) push(boss[2]!, lever, 'lever')
  }

  // A file about one boss (`local BOSS_NAME = "X"`): its `…CENTER…` / `BOSS…POS…` variables are the
  // room, its `…LEVER…` ones the lever.
  const named = [...src.matchAll(/^\s*(?:local\s+)?[A-Za-z_]\w*\s*=\s*(["'])((?:(?!\1).)+)\1\s*$/gm)].map((m) => m[2]!).filter((n) => want(n))
  if (new Set(named.map((n) => want(n))).size === 1) {
    for (const [v, p] of vars) {
      if (/lever/i.test(v)) push(named[0]!, p, 'lever')
      else if (/center|boss_?pos|boss_?position|boss_?spawn/i.test(v)) push(named[0]!, p, 'room')
    }
  }

  // script: Game.createMonster("X", <position>)
  for (const m of src.matchAll(/Game\.createMonster\(\s*(["'])((?:(?!\1).)+)\1\s*,\s*([^\n]*)/g)) {
    const arg = m[3]!
    let pos = literalPosition(arg.split(/\)\s*,|\)\s*\)/)[0] + ')')
    if (!pos) {
      const v = arg.match(/^([\w.]+)/)?.[1]?.split('.').pop()
      pos = v ? (vars.get(v) ?? null) : null
    }
    push(m[2]!, pos, 'script')
  }

  // nearby: the quoted name within three lines of a position.
  const lines = src.split('\n')
  lines.forEach((line, i) => {
    for (const q of line.matchAll(/(["'])((?:(?!\1).){3,60})\1/g)) {
      const name = want(q[2]!)
      if (!name || out.some((p) => p.name === name && p.file === file)) continue
      for (let d = 0; d <= 3; d++) {
        const near = [lines[i + d], lines[i - d]].map((l) => (l ? literalPosition(l) : null)).find((p) => p && isMapPoint(p))
        if (near) {
          push(q[2]!, near, 'nearby')
          break
        }
      }
    }
  })
  return out
}

