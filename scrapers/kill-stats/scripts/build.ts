/**
 * `generated/bosses.json` (and `boss-names.json`): how each world-spawning boss respawns, and the day each world last killed
 * it, from the last year of github.com/tibiamaps/tibia-kill-stats (see `src/stats.ts`).
 *
 * The repository adds one file per world per day (~8 GB a year unpacked), so it is kept as a bare,
 * shallow clone in `.cache/` (git-ignored, ~450 MB) and read with `git cat-file` without checking
 * anything out. Later runs only fetch the new days.
 *
 *   bun run --cwd scrapers/kill-stats build
 */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import bosstiary from '@tibia100/tibia-wiki/generated/v1/bosstiary'
import { bossStats, daysBetween, gapsOf, isWorldSpawn, type BossStats } from '../src/stats'

const REPO = 'https://github.com/tibiamaps/tibia-kill-stats.git'
const CACHE = process.env.KILL_STATS_REPO ?? join(import.meta.dir, '..', '.cache', 'tibia-kill-stats.git')
const OUT = join(import.meta.dir, '..', 'generated', 'bosses.json')
/** The names alone, for the Worker that records new kills each day (`apps/observer-proxy`). */
const NAMES_OUT = join(import.meta.dir, '..', 'generated', 'boss-names.json')
const YEAR = 365

export type BossesFile = {
  source: string
  /** First and last day read. */
  from: string
  to: string
  /** By boss name as the kill statistics write it. */
  bosses: Record<string, BossStats>
  /** World → boss name → last day it was killed there (bosses not killed in the year are absent). */
  lastKill: Record<string, Record<string, string>>
}

function git(...args: string[]): string {
  const r = Bun.spawnSync(['git', `--git-dir=${CACHE}`, ...args], { stderr: 'inherit' })
  if (r.exitCode !== 0) throw new Error(`git ${args.join(' ')} failed`)
  return r.stdout.toString()
}

if (!existsSync(CACHE)) {
  console.log(`cloning ${REPO} (shallow, ~450 MB) into ${CACHE}`)
  const r = Bun.spawnSync(['git', 'clone', '--bare', '--depth', '1', '--single-branch', REPO, CACHE], { stdout: 'inherit', stderr: 'inherit' })
  if (r.exitCode !== 0) throw new Error('clone failed')
} else {
  git('fetch', '--depth', '1', 'origin', '+refs/heads/main:refs/heads/main')
}
const sha = git('rev-parse', 'HEAD').trim()

// data/<world>/<YYYY-MM-DD>.json, the last YEAR days.
const all = git('ls-tree', '-r', '--name-only', 'HEAD', 'data')
  .trim()
  .split('\n')
  .filter((f) => /^data\/[^_/][^/]*\/\d{4}-\d{2}-\d{2}\.json$/.test(f))
const to = all.map((f) => f.slice(-15, -5)).reduce((a, b) => (a > b ? a : b))
const files = all.filter((f) => daysBetween(f.slice(-15, -5), to) < YEAR)
const from = files.map((f) => f.slice(-15, -5)).reduce((a, b) => (a < b ? a : b))

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const bossNames = new Set(bosstiary.map((b) => norm(b.name)))

// world → date → boss → kills (only the days and bosses with kills); world → days with a file.
const kills = new Map<string, Map<string, Map<string, number>>>()
const days = new Map<string, string[]>()

type Entry = { race: string; last_day_killed: number }
const proc = Bun.spawn(['git', `--git-dir=${CACHE}`, 'cat-file', '--batch'], { stdin: 'pipe', stdout: 'pipe' })
for (const f of files) proc.stdin.write(`HEAD:${f}\n`)
proc.stdin.end()
const reader = proc.stdout.getReader()
let buf = new Uint8Array(0)
const fill = async (n: number) => {
  while (buf.length < n) {
    const { value, done } = await reader.read()
    if (done) throw new Error('git cat-file ended early')
    const next = new Uint8Array(buf.length + value.length)
    next.set(buf)
    next.set(value, buf.length)
    buf = next
  }
}
const text = new TextDecoder()
for (const f of files) {
  let nl: number
  while ((nl = buf.indexOf(10)) < 0) await fill(buf.length + 1)
  const size = Number(text.decode(buf.subarray(0, nl)).split(' ')[2])
  await fill(nl + 1 + size + 1)
  const body = text.decode(buf.subarray(nl + 1, nl + 1 + size))
  buf = buf.slice(nl + 2 + size)
  let stats: { world?: string; entries?: Entry[] } | undefined
  try {
    stats = (JSON.parse(body) as { killstatistics?: typeof stats }).killstatistics
  } catch {
    continue
  }
  if (!stats?.world || !stats.entries) continue
  const date = f.slice(-15, -5)
  const world = stats.world
  days.set(world, [...(days.get(world) ?? []), date])
  let byDate = kills.get(world)
  if (!byDate) kills.set(world, (byDate = new Map()))
  for (const e of stats.entries) {
    if (e.last_day_killed > 0 && bossNames.has(norm(e.race))) {
      let day = byDate.get(date)
      if (!day) byDate.set(date, (day = new Map()))
      day.set(e.race, e.last_day_killed)
    }
  }
}
await proc.exited

// Gaps and kills per kill day, per boss over all worlds; the last kill per world.
const gaps = new Map<string, number[]>()
const perDay = new Map<string, { kills: number; days: number }>()
const lastKill: BossesFile['lastKill'] = {}
for (const [world, byDate] of kills) {
  const dates = [...(days.get(world) ?? [])].sort()
  const killDays = new Map<string, string[]>()
  for (const date of dates) {
    for (const [race, n] of byDate.get(date) ?? []) {
      killDays.set(race, [...(killDays.get(race) ?? []), date])
      const p = perDay.get(race) ?? { kills: 0, days: 0 }
      p.kills += n
      p.days++
      perDay.set(race, p)
    }
  }
  for (const [race, list] of killDays) {
    gaps.set(race, [...(gaps.get(race) ?? []), ...gapsOf(dates, list)])
    ;(lastKill[world] ??= {})[race] = list.at(-1)!
  }
}

const bosses: BossesFile['bosses'] = {}
for (const [race, g] of [...gaps].sort(([a], [b]) => a.localeCompare(b))) {
  const p = perDay.get(race)!
  if (isWorldSpawn(g, p.kills / p.days)) bosses[race] = bossStats(g)
}
for (const world of Object.keys(lastKill)) {
  for (const race of Object.keys(lastKill[world]!)) if (!bosses[race]) delete lastKill[world]![race]
}
const sortedLast = Object.fromEntries(Object.keys(lastKill).sort().map((w) => [w, lastKill[w]!]))

const out: BossesFile = { source: `tibiamaps/tibia-kill-stats@${sha}`, from, to, bosses, lastKill: sortedLast }
writeFileSync(OUT, `${JSON.stringify(out)}\n`)
writeFileSync(NAMES_OUT, `${JSON.stringify(Object.keys(bosses))}\n`)
console.log(`${Object.keys(bosses).length} world-spawning bosses, ${Object.keys(sortedLast).length} worlds, ${from} → ${to}`)
