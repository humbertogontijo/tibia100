/**
 * Server-save boot detection from TibiaData's world list.
 *
 * Every world goes offline at server save (10:00 Europe/Berlin) and comes back a few minutes
 * later. We poll `GET /v5/worlds`, remember when each world was first seen offline in this cycle,
 * and record the first observation where it is online again as its boot.
 *
 * Observation times come from TibiaData's `information.timestamp` (when it scraped tibia.com),
 * so a boot is known to have happened in (`lastOfflineAt`, `bootedAt`].
 */

export const TIBIADATA_WORLDS_URL = 'https://api.tibiadata.com/v5/worlds'

/** Worlds seen offline earlier than this before server save are ignored (clock skew, early flips). */
export const OFFLINE_LEAD_MS = 5 * 60 * 1000

/** Hour (local) of the daily server save. */
const SERVER_SAVE_HOUR = 10
const SERVER_SAVE_ZONE = 'Europe/Berlin'

export type WorldStatus = 'online' | 'offline' | 'unknown'

export type WorldSnapshot = {
  /** When TibiaData scraped tibia.com (ISO). */
  observedAt: string
  worlds: { name: string; status: WorldStatus; playersOnline: number }[]
}

export type WorldBoot = {
  /** First observation of this world offline in the cycle. */
  offlineAt: string | null
  /** Last observation of this world offline (lower bound of the boot). */
  lastOfflineAt: string | null
  /** First observation online after being offline (upper bound of the boot). */
  bootedAt: string | null
  playersAtBoot: number | null
}

export type ServerSaveCycle = {
  /** Berlin calendar date of the server save (YYYY-MM-DD). */
  date: string
  serverSaveAt: string
  source: string
  startedAt: string
  updatedAt: string
  /** True once every world that went offline is back (or the deadline passed). */
  complete: boolean
  /** No run watched this server save (GitHub never started one in time); `worlds` is empty. */
  missed?: boolean
  worlds: Record<string, WorldBoot>
}

function berlinParts(at: Date): { y: number; m: number; d: number; h: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: SERVER_SAVE_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at)
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value)
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') }
}

/** Berlin calendar date (YYYY-MM-DD) of an instant. */
export function berlinDate(at: Date): string {
  const { y, m, d } = berlinParts(at)
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** The server save instant on a Berlin calendar date (10:00 CET = 09:00Z, 10:00 CEST = 08:00Z). */
export function serverSaveAt(date: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  // Try CET (UTC+1) first; if Berlin reads 11:00 at that instant it is CEST (UTC+2).
  const cet = new Date(Date.UTC(y, m - 1, d, SERVER_SAVE_HOUR - 1))
  return berlinParts(cet).h === SERVER_SAVE_HOUR ? cet : new Date(cet.getTime() - 3_600_000)
}

export function parseWorldsResponse(raw: unknown): WorldSnapshot {
  const body = raw as {
    worlds?: { regular_worlds?: unknown[] }
    information?: { timestamp?: unknown }
  }
  const list = body?.worlds?.regular_worlds
  if (!Array.isArray(list)) throw new Error('[server-save] response has no worlds.regular_worlds')
  const ts = body.information?.timestamp
  const observedAt = typeof ts === 'string' && !Number.isNaN(Date.parse(ts)) ? new Date(ts).toISOString() : new Date().toISOString()
  const worlds = list.flatMap((w) => {
    const row = w as { name?: unknown; status?: unknown; players_online?: unknown }
    if (typeof row.name !== 'string' || !row.name) return []
    const status: WorldStatus = row.status === 'online' || row.status === 'offline' ? row.status : 'unknown'
    const playersOnline = typeof row.players_online === 'number' ? row.players_online : 0
    return [{ name: row.name, status, playersOnline }]
  })
  return { observedAt, worlds }
}

export function newCycle(date: string, startedAt: Date): ServerSaveCycle {
  return {
    date,
    serverSaveAt: serverSaveAt(date).toISOString(),
    source: TIBIADATA_WORLDS_URL,
    startedAt: startedAt.toISOString(),
    updatedAt: startedAt.toISOString(),
    complete: false,
    worlds: {},
  }
}

/** Fold one snapshot into the cycle. Returns the names of worlds that booted in this snapshot. */
export function observe(cycle: ServerSaveCycle, snap: WorldSnapshot): string[] {
  const at = Date.parse(snap.observedAt)
  if (at < Date.parse(cycle.serverSaveAt) - OFFLINE_LEAD_MS) return []
  cycle.updatedAt = snap.observedAt
  const booted: string[] = []
  for (const w of snap.worlds) {
    const rec = (cycle.worlds[w.name] ??= {
      offlineAt: null,
      lastOfflineAt: null,
      bootedAt: null,
      playersAtBoot: null,
    })
    if (rec.bootedAt) continue
    if (w.status === 'offline') {
      rec.offlineAt ??= snap.observedAt
      rec.lastOfflineAt = snap.observedAt
    } else if (w.status === 'online' && rec.offlineAt) {
      rec.bootedAt = snap.observedAt
      rec.playersAtBoot = w.playersOnline
      booted.push(w.name)
    }
  }
  return booted
}

/**
 * Whether polling can stop: every world that went offline has booted, and we are past the point
 * where a world still showing online can be assumed to have been missed (`settleMs` after SS).
 */
export function isSettled(cycle: ServerSaveCycle, now: Date, settleMs: number): boolean {
  const recs = Object.values(cycle.worlds)
  if (recs.length === 0) return false
  if (recs.some((r) => r.offlineAt && !r.bootedAt)) return false
  const anyOffline = recs.some((r) => r.offlineAt)
  return anyOffline && now.getTime() >= Date.parse(cycle.serverSaveAt) + settleMs
}

export type RunPlan =
  /** This server save is already recorded (or marked missed). */
  | { action: 'done'; date: string }
  /** Today's server save passed without a run watching it: record it as missed. */
  | { action: 'missed'; date: string }
  /** The next server save is too far ahead for one job; a later run takes it. */
  | { action: 'later'; date: string; leadMs: number }
  /** Watch this server save (waiting for it first if it is ahead). */
  | { action: 'watch'; date: string }

/**
 * What a run started at `now` should do. `recorded(date)` says whether that date's file already
 * exists with `complete` set.
 */
export function planRun(
  now: Date,
  recorded: (date: string) => boolean,
  opts: { maxLeadMs: number; maxLateMs: number; force?: boolean },
): RunPlan {
  const today = berlinDate(now)
  const sinceToday = now.getTime() - serverSaveAt(today).getTime()
  if (sinceToday >= 0) {
    if (sinceToday <= opts.maxLateMs) {
      return recorded(today) ? { action: 'done', date: today } : { action: 'watch', date: today }
    }
    if (!recorded(today)) return { action: 'missed', date: today }
  }
  const date = sinceToday >= 0 ? berlinDate(new Date(serverSaveAt(today).getTime() + 24 * 3_600_000)) : today
  if (recorded(date)) return { action: 'done', date }
  const leadMs = serverSaveAt(date).getTime() - now.getTime()
  if (!opts.force && leadMs > opts.maxLeadMs) return { action: 'later', date, leadMs }
  return { action: 'watch', date }
}
