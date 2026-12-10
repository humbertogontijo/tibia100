/**
 * Where kill statistics come from. Everything else reads them through {@link KillStatsSource}, so
 * moving to another source means writing another one of these.
 *
 * Days are file days: the statistics of day D count the kills of D − 1 (tibia.com publishes the
 * day's statistics after server save).
 */

/** Race (as the kill statistics write it) → creatures of it killed that day. */
export type DayKills = Record<string, number>

export interface KillStatsSource {
  /** The newest day the source has for `world` (YYYY-MM-DD), or null when it doesn't have the world. */
  latest(world: string): Promise<string | null>
  /** One day of `world`, or null when the source has no statistics for that day. */
  day(world: string, date: string): Promise<DayKills | null>
}

export type Fetcher = (url: string) => Promise<Response>

/** github.com/tibiamaps/tibia-kill-stats: one file per world per day, `data/<world>/<YYYY-MM-DD>.json`. */
export const TIBIAMAPS_REPO = 'https://github.com/tibiamaps/tibia-kill-stats.git'
/** The same files over HTTP; raw.githubusercontent.com answers any origin, so the browser can read them. */
export const TIBIAMAPS_RAW = 'https://raw.githubusercontent.com/tibiamaps/tibia-kill-stats/main/data'

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** One tibiamaps day file: its world and the races killed that day (none when it isn't one). */
export function parseTibiamapsDay(json: unknown): { world: string; kills: DayKills } | null {
  const stats = (json as { killstatistics?: { world?: unknown; entries?: unknown } } | null)?.killstatistics
  if (!stats || typeof stats.world !== 'string' || !Array.isArray(stats.entries)) return null
  const kills: DayKills = {}
  for (const e of stats.entries as { race?: unknown; last_day_killed?: unknown }[]) {
    if (typeof e?.race === 'string' && typeof e.last_day_killed === 'number' && e.last_day_killed > 0) kills[e.race] = e.last_day_killed
  }
  return { world: stats.world, kills }
}

export function tibiamapsSource(get: Fetcher = (url) => fetch(url)): KillStatsSource {
  const folder = (world: string) => `${TIBIAMAPS_RAW}/${encodeURIComponent(world.toLowerCase())}`
  return {
    async latest(world) {
      const res = await get(`${folder(world)}/latest.json`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`${world} latest.json: HTTP ${res.status}`)
      const date = (await res.text()).trim().replace(/\.json$/, '')
      if (!DATE.test(date)) throw new Error(`${world} latest.json: ${date}`)
      return date
    },
    async day(world, date) {
      const res = await get(`${folder(world)}/${date}.json`)
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`${world} ${date}: HTTP ${res.status}`)
      const day = parseTibiamapsDay(await res.json())
      if (!day) throw new Error(`${world} ${date}: not a kill statistics file`)
      return day.kills
    },
  }
}
