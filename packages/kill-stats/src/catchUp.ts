/**
 * A world's kills of world-spawning creatures since a build. The build bakes in the last kills as of
 * its `asOf`; this reads the world's days after it from a {@link KillStatsSource}. Past days never
 * change, so the caller keeps what this returns and later calls read only newer days.
 */
import type { KillStatsSource } from './source'

/** Look for a newer day at most this often (a day is published once, around 04:00 Berlin). */
export const RECHECK_MS = 30 * 60_000
/** A build older than this many days is left alone: catching up would be too many reads. */
export const MAX_DAYS = 90
/** Days read at once. */
const PARALLEL = 4
/**
 * Stop reading after this many missing days in a row, so a world the source stopped writing (its
 * `latest` can still move) costs a few reads. Which worlds exist is the caller's list, not this.
 * Whole days missing on every world (the source's outages) have lasted 4.
 */
export const MAX_MISSING_DAYS = 7

/** The last day read, the first of the unbroken run ending there, and race → day of its last kill. */
export type RecentKills = { date: string | null; from: string | null; kills: Record<string, string> }

/** What the caller keeps per world. */
export type SavedKills = RecentKills & { date: string; from: string; checkedAt: number }

const DAY = 86_400_000
const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY).toISOString().slice(0, 10)

/** The days after `after` up to `to`, oldest first (stops once past MAX_DAYS). */
function daysAfter(after: string, to: string): string[] {
  const out: string[] = []
  for (let d = nextDay(after); d <= to && out.length <= MAX_DAYS; d = nextDay(d)) out.push(d)
  return out
}

/**
 * Bring `saved` up to the newest day for `world`, keeping only the `tracked` races. A build at or
 * after `asOf` keeps what was saved (its days still follow on); an older one starts over from the
 * build. Reads stop at the first failure, so `date` always ends an unbroken run of days. A day the
 * source has no statistics for counts as read with no kills, as the build reads it, but only once
 * a day with statistics follows: missing days at the end are asked for again next time, and more
 * than {@link MAX_MISSING_DAYS} of them in a row stop the reading.
 */
export async function catchUp(
  saved: SavedKills | null,
  world: string,
  asOf: string,
  tracked: (race: string) => boolean,
  source: KillStatsSource,
  now = Date.now(),
): Promise<SavedKills> {
  const reuse = saved && saved.from <= nextDay(asOf)
  const base: SavedKills = reuse
    ? { ...saved, date: saved.date > asOf ? saved.date : asOf, kills: { ...saved.kills } }
    : { date: asOf, from: nextDay(asOf), kills: {}, checkedAt: 0 }
  if (reuse && now - saved.checkedAt < RECHECK_MS) return base

  const latest = await source.latest(world)
  // A world the source doesn't have (new, merged away): nothing to add.
  if (!latest) return { ...base, checkedAt: now }
  const days = daysAfter(base.date, latest)
  if (days.length > MAX_DAYS) return { ...base, checkedAt: now }
  let missing = 0
  for (let i = 0; i < days.length; i += PARALLEL) {
    const chunk = days.slice(i, i + PARALLEL)
    const read = await Promise.allSettled(chunk.map((d) => source.day(world, d)))
    for (const [j, r] of read.entries()) {
      // Keep what was read before the failure; the next call goes on from there.
      if (r.status === 'rejected') return { ...base, checkedAt: 0 }
      if (!r.value) {
        if (++missing > MAX_MISSING_DAYS) return { ...base, checkedAt: now }
        continue
      }
      const day = chunk[j]!
      for (const [race, n] of Object.entries(r.value)) if (n > 0 && tracked(race)) base.kills[race] = day
      base.date = day
      missing = 0
    }
  }
  return { ...base, checkedAt: now }
}
