/**
 * The chance a world-spawning boss is killed today on a world, from how it respawns (the days
 * between kills on every world, `spawn-chances.json`) and the day the world last killed it.
 *
 * Days: the kill statistics file of day D counts the kills of the day before, so a boss in file D
 * was killed on D − 1. The site bakes in the last kills as of its build; the Worker records the days
 * since (`/spawns/kills/<World>`), and is used when it has every day since the build.
 */
import type { SpawnChancesFile, SpawnRespawn } from '@tibia100/shared/siteData'

const DAY = 86_400_000
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY)
const dateOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)

/** What the Worker has for one world: the last file day recorded, the first of its unbroken run,
 * and boss name → file day of its last kill. */
export type WorkerKills = { date: string | null; from: string | null; kills: Record<string, string> }

export type SpawnChance = {
  key: string
  respawn: SpawnRespawn
  /** The server day of the last kill (null: none in the year read). */
  lastKill: string | null
  /** Days from the last kill to today (null when none known). */
  daysSince: number | null
  /** Days after the last kill the statistics already cover with no kill (null when none known). */
  known: number | null
  /** Chance it is killed today, given no kill recorded since `lastKill`. */
  chance: number
  /** Before its usual earliest respawn, inside the usual window, or past it. */
  phase: 'early' | 'window' | 'late' | 'unknown'
}

/** Chance of a kill exactly `n` days after the last, given none in the first `known` days. */
export function chanceOn(r: SpawnRespawn, known: number, n: number): number {
  const h = (d: number) => (d >= 1 ? (r.hazard[d - 1] ?? r.tail) : 0)
  let survive = 1
  for (let d = known + 1; d < n; d++) survive *= 1 - h(d)
  return survive * h(n)
}

/**
 * Every world-spawning creature on `world` for the server day `today` (`YYYY-MM-DD`). `keyOf` turns a
 * kill-statistics race name (the Worker's) into a catalog key.
 */
export function worldChances(
  file: SpawnChancesFile,
  world: string,
  today: string,
  worker: WorkerKills | null,
  keyOf: (name: string) => string | undefined,
): { chances: SpawnChance[]; asOf: string } {
  const built = file.lastKill[world] ?? {}
  // File day of the last kill, per key; `upTo`: the last file day known.
  const last = new Map<string, number>()
  for (const [key, ago] of Object.entries(built)) last.set(key, dayNo(file.asOf) - ago)
  let upTo = dayNo(file.asOf)
  if (worker?.date && worker.from && dayNo(worker.from) <= upTo + 1 && dayNo(worker.date) > upTo) {
    upTo = dayNo(worker.date)
    for (const [name, date] of Object.entries(worker.kills)) {
      const key = keyOf(name)
      if (key && file.creatures[key]) last.set(key, Math.max(last.get(key) ?? 0, dayNo(date)))
    }
  }
  // Today's kills land in tomorrow's file.
  const next = dayNo(today) + 1
  const chances = Object.entries(file.creatures).map(([key, respawn]) => chanceFor(key, respawn, last.get(key), upTo, next))
  return { chances, asOf: dateOf(upTo - 1) }
}

/** One boss: `at`, the file day of its last kill; `upTo`, the last file day known; `next`, the file
 * day today's kills land in. */
function chanceFor(key: string, respawn: SpawnRespawn, at: number | undefined, upTo: number, next: number): SpawnChance {
  if (at == null) return { key, respawn, lastKill: null, daysSince: null, known: null, chance: respawn.tail, phase: 'unknown' }
  // Early in the server day the statistics may already cover it: then it's the next day's chance.
  const n = Math.max(next - at, upTo - at + 1)
  const known = Math.max(0, upTo - at)
  const chance = chanceOn(respawn, known, n)
  const [lo, , hi] = respawn.window
  return {
    key,
    respawn,
    lastKill: dateOf(at - 1),
    daysSince: n,
    known,
    chance,
    phase: n < lo ? 'early' : n > hi ? 'late' : 'window',
  }
}

/** One boss on every world, from the build's kills alone (the Worker is asked for one world only). */
export function acrossWorlds(file: SpawnChancesFile, key: string, today: string): { world: string; chance: SpawnChance }[] {
  const respawn = file.creatures[key]
  if (!respawn) return []
  const upTo = dayNo(file.asOf)
  const next = dayNo(today) + 1
  return Object.entries(file.lastKill).map(([world, kills]) => {
    const ago = kills[key]
    return { world, chance: chanceFor(key, respawn, ago == null ? undefined : upTo - ago, upTo, next) }
  })
}

/**
 * The days ahead, from today (`day` 0): the chance the next kill falls on each one, given none
 * recorded since the last, and the chance it has happened by the end of it.
 */
export function forecast(c: SpawnChance, days: number): { day: number; chance: number; within: number }[] {
  const out: { day: number; chance: number; within: number }[] = []
  let within = 0
  for (let day = 0; day < days; day++) {
    const chance =
      c.daysSince == null || c.known == null
        ? c.respawn.tail * (1 - c.respawn.tail) ** day
        : chanceOn(c.respawn, c.known, c.daysSince + day)
    within += chance
    out.push({ day, chance, within: Math.min(1, within) })
  }
  return out
}

/** How many days pass between kills, over every world: `share[d - 1]`, the share of gaps of `d` days. */
export function gapShares(r: SpawnRespawn, days: number): number[] {
  const out: number[] = []
  let survive = 1
  for (let d = 1; d <= days; d++) {
    const h = r.hazard[d - 1] ?? r.tail
    out.push(survive * h)
    survive *= 1 - h
  }
  return out
}
