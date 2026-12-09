/**
 * The chance a world-spawning boss is killed today on a world, from how it respawns (the days
 * between kills on every world, `boss-chances.json`) and the day the world last killed it.
 *
 * Days: the kill statistics file of day D counts the kills of the day before, so a boss in file D
 * was killed on D − 1. The site bakes in the last kills as of its build; the Worker records the days
 * since (`/bosses/kills/<World>`), and is used when it has every day since the build.
 */
import type { BossChancesFile, BossRespawn } from '@tibia100/shared/siteData'

const DAY = 86_400_000
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY)
const dateOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10)

/** What the Worker has for one world: the last file day recorded, the first of its unbroken run,
 * and boss name → file day of its last kill. */
export type WorkerKills = { date: string | null; from: string | null; kills: Record<string, string> }

export type BossChance = {
  key: string
  respawn: BossRespawn
  /** The server day of the last kill (null: none in the year read). */
  lastKill: string | null
  /** Days from the last kill to today (null when none known). */
  daysSince: number | null
  /** Chance it is killed today, given no kill recorded since `lastKill`. */
  chance: number
  /** Before its usual earliest respawn, inside the usual window, or past it. */
  phase: 'early' | 'window' | 'late' | 'unknown'
}

/** Chance of a kill exactly `n` days after the last, given none in the first `known` days. */
export function chanceOn(r: BossRespawn, known: number, n: number): number {
  const h = (d: number) => (d >= 1 ? (r.hazard[d - 1] ?? r.tail) : 0)
  let survive = 1
  for (let d = known + 1; d < n; d++) survive *= 1 - h(d)
  return survive * h(n)
}

/**
 * Every world-spawning boss on `world` for the server day `today` (`YYYY-MM-DD`). `keyOf` turns a
 * kill-statistics boss name (the Worker's) into a bosstiary key.
 */
export function worldChances(
  file: BossChancesFile,
  world: string,
  today: string,
  worker: WorkerKills | null,
  keyOf: (name: string) => string | undefined,
): { chances: BossChance[]; asOf: string } {
  const built = file.lastKill[world] ?? {}
  // File day of the last kill, per key; `upTo`: the last file day known.
  const last = new Map<string, number>()
  for (const [key, ago] of Object.entries(built)) last.set(key, dayNo(file.asOf) - ago)
  let upTo = dayNo(file.asOf)
  if (worker?.date && worker.from && dayNo(worker.from) <= upTo + 1 && dayNo(worker.date) > upTo) {
    upTo = dayNo(worker.date)
    for (const [name, date] of Object.entries(worker.kills)) {
      const key = keyOf(name)
      if (key && file.bosses[key]) last.set(key, Math.max(last.get(key) ?? 0, dayNo(date)))
    }
  }
  // Today's kills land in tomorrow's file.
  const next = dayNo(today) + 1
  const chances = Object.entries(file.bosses).map(([key, respawn]): BossChance => {
    const at = last.get(key)
    if (at == null) return { key, respawn, lastKill: null, daysSince: null, chance: respawn.tail, phase: 'unknown' }
    // Early in the server day the statistics may already cover it: then it's the next day's chance.
    const n = Math.max(next - at, upTo - at + 1)
    const chance = chanceOn(respawn, Math.max(0, upTo - at), n)
    const [lo, , hi] = respawn.window
    return {
      key,
      respawn,
      lastKill: dateOf(at - 1),
      daysSince: n,
      chance,
      phase: n < lo ? 'early' : n > hi ? 'late' : 'window',
    }
  })
  return { chances, asOf: dateOf(upTo - 1) }
}
