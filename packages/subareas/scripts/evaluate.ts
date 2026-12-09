/**
 * How well does growing subareas from points reproduce CipSoft's own shapes? The 212 surface
 * subareas with a map.dat mask are the answer key: hide the masks, grow every subarea from the
 * points we'd have for an underground one (map.dat label, NPCs), and score each against its mask
 * on the walkable tiles of floor 7.
 *
 * `--experiment npc` tests the floors off the surface instead: map.dat tags every NPC with its
 * subarea, 400 of them underground. The NPCs are split into 5 folds by (subarea, floor); each fold
 * is hidden in turn, the rest grow from the masks, labels and the other NPCs, and a hidden NPC
 * scores when its tile lands in its own subarea. `--mask-floors 0-7` also lays each mask on the
 * floors above the surface.
 *
 * Usage: `bun run evaluate [--experiment surface|npc] [--mask-floors 7] [--step 2] [--diagonal 3]
 * [--floor-cost 10] [--link-reach 2]`
 */
import mapdata from '@tibia100/data/tibia-client/mapdata'
import { parseArgs } from 'node:util'
import { DEFAULTS, WALL, fillIslands, grow, indexOf, snap, votePockets, type GrowOptions, type Start } from '../src/grow'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { FINGERPRINT, areaBoxes, fingerprint } from '../src/fingerprint'
import { pockets } from '../src/grow'
import { loadSpawns } from './spawns'
import type { Kind } from '@tibia100/crystal-server'
import { jumps, openDoors } from './links'
import { MAX_STAIRS, loadWorld } from './world'

const { values: args } = parseArgs({
  options: {
    step: { type: 'string' },
    diagonal: { type: 'string' },
    'floor-cost': { type: 'string' },
    'link-reach': { type: 'string' },
    'link-to': { type: 'string', default: 'change' },
    experiment: { type: 'string', default: 'surface' },
    'mask-floors': { type: 'string', default: '7' },
    islands: { type: 'boolean', default: false },
    vote: { type: 'boolean', default: false },
    fingerprint: { type: 'string', default: 'off' },
    links: { type: 'string' },
    doors: { type: 'boolean', default: false },
    'maskless-floor-cost': { type: 'string' },
    'masked-floor-cost': { type: 'string' },
    'jump-cost': { type: 'string' },
    wiki: { type: 'string', default: 'off' },
    'wiki-head': { type: 'string', default: '0' },
    quiet: { type: 'boolean', default: false },
  },
})
const opts: GrowOptions = {
  step: Number(args.step ?? DEFAULTS.step),
  diagonal: Number(args.diagonal ?? DEFAULTS.diagonal),
  floorCost: Number(args['floor-cost'] ?? DEFAULTS.floorCost),
  linkReach: Number(args['link-reach'] ?? DEFAULTS.linkReach),
  linkTo: args['link-to'] as 'change' | 'walk',
}

type Sub = { id: number; name: string; area: number; label: [number, number, number] | null; origin: [number, number, number] | null; runs: [number, number, number][] }
const subs = mapdata.subarea as Sub[]
const npcs = mapdata.npc as { name: string; at: [number, number, number] | null; subarea: number }[]
const name = new Map(subs.map((s) => [s.id, s.name]))

let t = performance.now()
const world = loadWorld(Number(process.env.MAX_STAIRS ?? MAX_STAIRS))
// `--links floor,ladder,teleport,script,travel`: Crystal Server's links (scrapers/crystal-map);
// `--doors`: its door tiles walkable.
if (args.links) opts.jumps = jumps(world, args.links.split(',') as Kind[])
if (args['jump-cost']) opts.jumpCost = Number(args['jump-cost'])
// `--maskless-floor-cost`: what changing floor costs subareas without a CipSoft mask.
// `--masked-floor-cost`: the same for subareas with one.
if (args['maskless-floor-cost'] || args['masked-floor-cost']) {
  opts.floorCostOf = new Uint32Array(65536).fill(Number(args['maskless-floor-cost'] ?? opts.floorCost))
  for (const s of subs) if (s.origin) opts.floorCostOf[s.id] = Number(args['masked-floor-cost'] ?? opts.floorCost)
}
if (args.doors) console.log(`doors opened: ${openDoors(world)}`)
console.log(`world ${world.w}×${world.h}×${world.floors} in ${Math.round(performance.now() - t)} ms`)

// The answer key: each walkable floor-7 tile's subarea by mask (smallest mask wins an overlap).
const SURFACE = 7
const truth = new Uint16Array(world.w * world.h)
/** The same over every tile, walls too (where the site's surface projection looks). */
const rawTruth = new Uint16Array(world.w * world.h)
const masked = subs.filter((s) => s.origin).sort((a, b) => size(b) - size(a))
function size(s: Sub) {
  return s.runs.reduce((n, r) => n + r[2], 0)
}
for (const s of masked) {
  const [ox, oy] = s.origin!
  for (const [row, col, len] of s.runs) {
    for (let k = 0; k < len; k++) {
      const i = indexOf(world, ox + col + k, oy + row, SURFACE)
      if (i >= 0) rawTruth[i - SURFACE * world.w * world.h] = s.id
      if (i >= 0 && world.tiles[i] !== WALL) truth[i - SURFACE * world.w * world.h] = s.id
    }
  }
}

// TibiaWiki pins (scripts/wiki.ts). `--wiki all` uses every pin, `--wiki off-mask` drops pins on
// floor 7 inside another subarea's mask (an entrance, not the place), `--wiki off` none.
const wikiFile = join(import.meta.dir, '..', '.cache', 'wiki-pins.json')
const wikiPins: { sub: number; i: number; head: number }[] = []
if (args.wiki !== 'off') {
  if (!existsSync(wikiFile)) throw new Error('no wiki pins: run `bun run scripts/wiki.ts`')
  const pins = JSON.parse(readFileSync(wikiFile, 'utf8')) as Record<string, { pins: [number, number, number][] }>
  let own = 0
  let other = 0
  let open = 0
  let dropped = 0
  for (const [id, { pins: ps }] of Object.entries(pins)) {
    for (const [x, y, z] of ps) {
      const i = snap(world, x, y, z, 4)
      if (i < 0) continue
      const tr = z === SURFACE ? truth[i - SURFACE * world.w * world.h]! : 0
      if (tr) tr === Number(id) ? own++ : other++
      else open++
      if (args.wiki === 'off-mask' && tr && tr !== Number(id)) {
        dropped++
        continue
      }
      wikiPins.push({ sub: Number(id), i, head: Number(args['wiki-head']) })
    }
  }
  console.log(`wiki pins: ${wikiPins.length} used, ${dropped} dropped; on a floor-7 mask: ${own} in their own, ${other} in another's; ${open} elsewhere`)
}

if (args.experiment === 'npc') await npcExperiment()
else surfaceExperiment()

function surfaceExperiment() {
  // Seeds: what an underground subarea could have too.
  const seeds: { sub: number; i: number; kind: 'label' | 'npc' | 'wiki' }[] = []
  for (const s of subs) if (s.label) seeds.push({ sub: s.id, i: snap(world, ...s.label, 12), kind: 'label' })
  for (const n of npcs) if (n.at && n.subarea) seeds.push({ sub: n.subarea, i: snap(world, ...n.at, 2), kind: 'npc' })
  const placed = [...seeds.filter((s) => s.i >= 0), ...wikiPins.map((p) => ({ ...p, kind: 'wiki' as const }))]
  const seeded = new Set(placed.map((s) => s.sub))
  const seedErrors = placed.filter((s) => {
    const z = Math.floor(s.i / (world.w * world.h))
    const tr = z === SURFACE ? truth[s.i - SURFACE * world.w * world.h] : 0
    return tr && tr !== s.sub
  })
  console.log(
    `seeds: ${placed.length} of ${seeds.length} placed; ${seeded.size} of ${subs.length} subareas seeded ` +
      `(${masked.filter((s) => seeded.has(s.id)).length} of ${masked.length} masked, ` +
      `${subs.filter((s) => !s.origin && seeded.has(s.id)).length} of ${subs.length - masked.length} maskless)`,
  )
  console.log(`seeds inside another subarea's mask: ${seedErrors.length} ${seedErrors.slice(0, 8).map((s) => `${s.kind}:${name.get(s.sub)}→${name.get(truth[s.i - SURFACE * world.w * world.h]!)}`).join(', ')}`)

  t = performance.now()
  const { label } = grow(world, placed, opts)
  if (args.islands) fillIslands(world, label)
  if (args.vote) vote(label, placed)
  console.log(`grown in ${Math.round(performance.now() - t)} ms`)

  // Score on floor 7, over tiles some mask claims.
  const plane = world.w * world.h
  const inter = new Map<number, number>()
  const predicted = new Map<number, number>()
  const actual = new Map<number, number>()
  let judged = 0
  let right = 0
  for (let i = 0; i < plane; i++) {
    const tr = truth[i]!
    if (!tr) continue
    const p = label[SURFACE * plane + i]!
    judged++
    actual.set(tr, (actual.get(tr) ?? 0) + 1)
    if (p) predicted.set(p, (predicted.get(p) ?? 0) + 1)
    if (p === tr) (right++, inter.set(tr, (inter.get(tr) ?? 0) + 1))
  }
  const rows = masked
    .filter((s) => actual.get(s.id))
    .map((s) => {
      const a = actual.get(s.id)!
      const p = predicted.get(s.id) ?? 0
      const n = inter.get(s.id) ?? 0
      return { s, seeded: seeded.has(s.id), iou: n / (a + p - n), recall: n / a, precision: p ? n / p : 0, tiles: a }
    })
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`
  const median = (xs: number[]) => (xs.sort((a, b) => a - b), xs[Math.floor(xs.length / 2)] ?? 0)
  const s1 = rows.filter((r) => r.seeded)
  console.log(`\noptions ${JSON.stringify(opts)}`)
  console.log(`tiles right: ${pct(right / judged)} of ${judged} judged floor-7 tiles`)
  console.log(`seeded masked subareas: ${s1.length}; median IoU ${pct(median(s1.map((r) => r.iou)))}; IoU ≥ 80%: ${s1.filter((r) => r.iou >= 0.8).length}; ≥ 50%: ${s1.filter((r) => r.iou >= 0.5).length}`)
  console.log(`size-weighted IoU (seeded): ${pct(s1.reduce((n, r) => n + r.iou * r.tiles, 0) / s1.reduce((n, r) => n + r.tiles, 0))}`)
  console.log('\nworst seeded:')
  for (const r of s1.sort((a, b) => a.iou - b.iou).slice(0, 15)) {
    console.log(`  ${r.s.name.padEnd(32)} IoU ${pct(r.iou).padStart(6)}  recall ${pct(r.recall).padStart(6)}  precision ${pct(r.precision).padStart(6)}  ${r.tiles} tiles`)
  }
}

async function npcExperiment() {
  const prints = args.fingerprint === 'off' ? null : await fingerprintSetup()
  const plane = world.w * world.h
  const [lo, hi] = args['mask-floors']!.split('-').map(Number) as [number, number?]
  const maskSeeds: { sub: number; i: number }[] = []
  for (let z = lo; z <= (hi ?? lo); z++) {
    for (let i = 0; i < plane; i++) if (truth[i] && world.tiles[z * plane + i] !== WALL) maskSeeds.push({ sub: truth[i]!, i: z * plane + i })
  }
  const labels = subs.filter((s) => s.label).map((s) => ({ sub: s.id, i: snap(world, ...s.label!, 12) }))
  const all = npcs
    .filter((n) => n.at && n.subarea)
    .map((n) => ({ n, i: snap(world, ...n.at!, 2), fold: hash(`${n.subarea}:${n.at![2]}`) % 5 }))
    .filter((n) => n.i >= 0)
  const group = (n: (typeof all)[number]) =>
    `${n.n.at![2] < SURFACE ? 'above' : n.n.at![2] === SURFACE ? 'surface' : 'below'} / ${masked.some((s) => s.id === n.n.subarea) ? 'masked' : 'maskless'}`
  const score = new Map<string, { right: number; wrong: number; none: number }>()
  const misses: string[] = []
  for (let fold = 0; fold < 5; fold++) {
    const t = performance.now()
    const seeds: Start[] = [...maskSeeds, ...labels, ...wikiPins, ...all.filter((n) => n.fold !== fold).map((n) => ({ sub: n.n.subarea, i: n.i }))]
    if (prints) seeds.push(...prints(new Set(seeds.filter((s) => !s.head).map((s) => s.sub))))
    const { label } = grow(world, seeds, opts)
    if (args.islands) fillIslands(world, label)
    if (args.vote) vote(label, seeds)
    const trained = new Set(seeds.map((s) => s.sub))
    for (const n of all.filter((n) => n.fold === fold)) {
      const key = `${group(n)}${trained.has(n.n.subarea) ? '' : ' (no seed)'}`
      const g = score.get(key) ?? { right: 0, wrong: 0, none: 0 }
      const p = label[n.i]!
      if (p === n.n.subarea) g.right++
      else if (p) (g.wrong++, misses.push(`${n.n.name} @${n.n.at!.join(',')}: ${name.get(n.n.subarea)} → ${name.get(p)}`))
      else g.none++
      score.set(key, g)
    }
    if (!args.quiet) console.log(`fold ${fold} grown in ${Math.round(performance.now() - t)} ms`)
  }
  console.log(`\noptions ${JSON.stringify(opts)} mask floors ${args['mask-floors']}${args.islands ? ' islands' : ''}${args.vote ? ' vote' : ''}${prints ? ` fingerprint ${args.fingerprint}` : ''}${args.links ? ` links ${args.links}` : ''}${args.doors ? ' doors' : ''}${args['maskless-floor-cost'] ? ` maskless floor ${args['maskless-floor-cost']}` : ''}${args['masked-floor-cost'] ? ` masked floor ${args['masked-floor-cost']}` : ''}${args['jump-cost'] ? ` jump ${args['jump-cost']}` : ''} wiki ${args.wiki} head ${args['wiki-head']}`)
  let r = 0
  let n = 0
  for (const [k, g] of [...score].sort()) {
    const total = g.right + g.wrong + g.none
    r += g.right
    n += total
    console.log(`  ${k.padEnd(32)} ${String(g.right).padStart(4)} / ${String(total).padStart(4)} right (${((g.right / total) * 100).toFixed(1)}%), ${g.none} unreached`)
  }
  console.log(`  all                  ${r} / ${n} (${((r / n) * 100).toFixed(1)}%)`)
  // What the site does today: a tile off the surface belongs to the surface mask above it.
  const proj = new Map<string, [number, number]>()
  for (const n of all) {
    const [x, y, z] = n.n.at!
    if (z === SURFACE) continue
    const i = indexOf(world, x, y, SURFACE)
    const k = `${z < SURFACE ? 'above' : 'below'} / ${masked.some((s) => s.id === n.n.subarea) ? 'masked' : 'maskless'}`
    const e = proj.get(k) ?? [0, 0]
    e[1]++
    if (i >= 0 && rawTruth[i - SURFACE * plane] === n.n.subarea) e[0]++
    proj.set(k, e)
  }
  console.log('surface projection (the site today):')
  for (const [k, [a, b]] of [...proj].sort()) console.log(`  ${k.padEnd(32)} ${String(a).padStart(4)} / ${String(b).padStart(4)} right (${((a / b) * 100).toFixed(1)}%)`)
  if (args.quiet) return
  console.log('\nsome misses:')
  for (const m of misses.slice(0, Number(process.env.MISSES ?? 25))) console.log(`  ${m}`)
}

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Pocket voting off the surface (floor 7 keeps its masks). */
function vote(label: Uint16Array, starts: Start[]) {
  return votePockets(world, label, starts, 0, SURFACE - 1) + votePockets(world, label, starts, SURFACE + 1, world.floors - 1)
}

/**
 * `--fingerprint <head>`: subareas without an official start get starts in the pockets (off floor
 * 7) whose spawns match TibiaWiki's creatures for them, inside their area's surface extent.
 */
async function fingerprintSetup() {
  const plane = world.w * world.h
  const wiki = JSON.parse(readFileSync(wikiFile, 'utf8')) as Record<string, { creatures?: string[] }>
  const lists = Object.values(wiki).map((w) => w.creatures ?? []).filter((l) => l.length)
  const { id } = pockets(world)
  for (let i = SURFACE * plane; i < (SURFACE + 1) * plane; i++) id[i] = 0
  const spawns = (await loadSpawns()).map((p) => ({ name: p.name, i: snap(world, p.x, p.y, p.z, 2) })).filter((s) => s.i >= 0)
  const boxes = areaBoxes(subs, mapdata.area as { id: number; label: number[] | null }[], Number(process.env.FP_MARGIN ?? 64))
  const xy = (i: number): [number, number] => {
    const r = i % plane
    return [world.x0 + (r % world.w), world.y0 + Math.floor(r / world.w)]
  }
  const head = Number(args.fingerprint)
  return (official: Set<number>) => {
    const candidates = subs
      .filter((s) => (process.env.FP_ALL || !official.has(s.id)) && !s.origin && wiki[s.id]?.creatures?.length && boxes.has(s.area))
      .map((s) => ({ sub: s.id, creatures: wiki[s.id]!.creatures!, box: boxes.get(s.area)! }))
    return fingerprint(candidates, lists, spawns, id, xy, {
      minShare: Number(process.env.FP_SHARE ?? FINGERPRINT.minShare),
      minSpawns: Number(process.env.FP_SPAWNS ?? FINGERPRINT.minSpawns),
      maxPockets: Number(process.env.FP_MAX ?? FINGERPRINT.maxPockets),
    }).map((m) => ({ sub: m.sub, i: m.i, head }))
  }
}
