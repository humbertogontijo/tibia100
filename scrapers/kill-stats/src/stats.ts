/**
 * Boss respawn patterns from daily kill statistics (github.com/tibiamaps/tibia-kill-stats: one file
 * per world per day, each creature's kills on the last day).
 *
 * A boss that spawns in the world is killed about once a spawn, so the days between kills on a
 * world follow its respawn time. Pooling those gaps over every world gives, for each number of days
 * since the last kill, how often the next kill came on that day (the hazard): the chance it is
 * killed today. Bosses fought through a lever or a quest are killed several times a day on busy
 * worlds; they have no respawn to predict and are left out.
 */

const DAY = 86_400_000

/** Whole days from `a` to `b` (`YYYY-MM-DD`). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY)
}

/**
 * Days between consecutive kill days on one world. `dates` are the days the world has a file for
 * (sorted); a gap spanning a day without a file is dropped, since a kill on that day is unseen.
 */
export function gapsOf(dates: string[], killDays: string[]): number[] {
  const index = new Map(dates.map((d, i) => [d, i]))
  const gaps: number[] = []
  for (let i = 1; i < killDays.length; i++) {
    const a = killDays[i - 1]!
    const b = killDays[i]!
    const gap = daysBetween(a, b)
    const span = index.get(b)! - index.get(a)!
    if (span === gap) gaps.push(gap)
  }
  return gaps
}

export type BossStats = {
  /** Gaps observed (over all worlds). */
  n: number
  /** Days between kills: 5th, 50th and 95th percentile. */
  window: [number, number, number]
  /** `hazard[d - 1]`: chance of a kill `d` days after the last one, given none before. */
  hazard: number[]
  /** The daily chance past the end of `hazard` (kills beyond it, spread over the days they took). */
  tail: number
}

/** `hazard` stops where fewer gaps than this are left to count from. */
export const MIN_AT_RISK = 20

export function bossStats(gaps: number[]): BossStats {
  const g = [...gaps].sort((a, b) => a - b)
  const q = (p: number) => g[Math.min(g.length - 1, Math.floor(p * g.length))]!
  const count = new Map<number, number>()
  for (const x of g) count.set(x, (count.get(x) ?? 0) + 1)
  const hazard: number[] = []
  let atRisk = g.length
  let d = 1
  for (; atRisk >= MIN_AT_RISK; d++) {
    const c = count.get(d) ?? 0
    hazard.push(Math.round((c / atRisk) * 1000) / 1000)
    atRisk -= c
  }
  // Beyond the table: geometric over what's left (kills / days those gaps spent past it).
  const past = g.filter((x) => x >= d)
  const days = past.reduce((s, x) => s + (x - d + 1), 0)
  const tail = days ? Math.round((past.length / days) * 1000) / 1000 : (hazard.at(-1) ?? 0)
  return { n: g.length, window: [q(0.05), q(0.5), q(0.95)], hazard, tail }
}

/** Killed about once per kill day, a few days apart: a boss that respawns on its own. */
export function isWorldSpawn(gaps: number[], killsPerKillDay: number): boolean {
  if (gaps.length < 50) return false
  const sorted = [...gaps].sort((a, b) => a - b)
  return killsPerKillDay <= 1.3 && sorted[Math.floor(sorted.length / 2)]! >= 3
}
