/**
 * Server-save boot detection from TibiaData's world list.
 *
 * Every world goes offline at server save (10:00 Europe/Berlin) and comes back a few minutes
 * later. We poll `GET /v5/worlds`, remember when each world was first seen offline in this cycle,
 * and record the first observation where it is online again as its boot.
 *
 * Observation times come from TibiaData's `information.timestamp` (when it scraped tibia.com),
 * so a boot is known to have happened in (`lastOfflineAt`, `bootedAt`].
 *
 * The list's `status` reads "offline" for a world that is up with nobody logged in, and it lags
 * the world's own page. So every minute the watcher also reads `GET /v5/world/<name>` for each
 * world still down, whose `status` is the world's real state ({@link observeWorld}).
 *
 * That is about 90 reads a minute, more than one Worker run may make (50 subrequests on the free
 * plan), so the worlds are split across {@link SERVER_SAVE_SHARDS} Workers ({@link shardWorlds}).
 * They fold what they read into one cycle held by a single Durable Object, through
 * {@link planTick} and {@link finishTick}.
 */
import { TIBIADATA_WORLDS_URL } from './source'

/**
 * Snapshots scraped earlier than this before server save are ignored. The watch starts at server
 * save, but TibiaData caches for a minute, so the first reads can be a little older.
 */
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

/** One world read from `GET /v5/world/<name>`. */
export type WorldDetail = { name: string; observedAt: string; status: WorldStatus; playersOnline: number }

export type WorldBoot = {
  /** First observation of this world offline in the cycle. */
  offlineAt: string | null
  /** Last observation of this world offline (lower bound of the boot). */
  lastOfflineAt: string | null
  /** First observation online after being offline (upper bound of the boot). */
  bootedAt: string | null
  playersAtBoot: number | null
  /** Which endpoint saw the boot: the world list, or the world's own page. */
  bootSource: 'list' | 'world' | null
  /** First world-detail read offline at or after SS: proof the detail endpoint saw it down. */
  detailOfflineAt: string | null
  /** Last world-detail read, to rotate checks fairly. */
  checkedAt: string | null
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

export function parseWorldResponse(raw: unknown): WorldDetail {
  const body = raw as {
    world?: { name?: unknown; status?: unknown; players_online?: unknown }
    information?: { timestamp?: unknown }
  }
  const w = body?.world
  if (!w || typeof w.name !== 'string' || !w.name) throw new Error('[server-save] response has no world')
  const ts = body.information?.timestamp
  const observedAt = typeof ts === 'string' && !Number.isNaN(Date.parse(ts)) ? new Date(ts).toISOString() : new Date().toISOString()
  const status: WorldStatus = w.status === 'online' || w.status === 'offline' ? w.status : 'unknown'
  return { name: w.name, observedAt, status, playersOnline: typeof w.players_online === 'number' ? w.players_online : 0 }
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
      bootSource: null,
      detailOfflineAt: null,
      checkedAt: null,
    })
    if (rec.bootedAt) continue
    if (w.status === 'offline') {
      rec.offlineAt ??= snap.observedAt
      rec.lastOfflineAt = snap.observedAt
    } else if (w.status === 'online' && rec.offlineAt) {
      rec.bootedAt = snap.observedAt
      rec.playersAtBoot = w.playersOnline
      rec.bootSource = 'list'
      booted.push(w.name)
    }
  }
  return booted
}

/**
 * Worlds to read from the world-detail endpoint this tick, at most `budget`: every world the list
 * shows down that has not booted (of `owned`, if given), least recently read first. The budget
 * only bites if a shard owns more worlds than it may read in one run. Every minute from SS on: a
 * boot can come at any time.
 */
export function detailCandidates(cycle: ServerSaveCycle, budget: number, owned?: Set<string>): string[] {
  return Object.entries(cycle.worlds)
    .filter(([name, r]) => r.offlineAt && !r.bootedAt && (!owned || owned.has(name)))
    .sort(([an, a], [bn, b]) => (a.checkedAt ?? '').localeCompare(b.checkedAt ?? '') || an.localeCompare(bn))
    .slice(0, budget)
    .map(([name]) => name)
}

/**
 * Fold one world-detail read into the cycle. Returns true if it saw the boot.
 *
 * Online before SS means the list's "offline" was only an empty world: that reading is dropped.
 * Online after SS counts as the boot only if this endpoint saw the world offline earlier in the
 * cycle; otherwise the list decides, as before.
 */
export function observeWorld(cycle: ServerSaveCycle, d: WorldDetail): boolean {
  const rec = cycle.worlds[d.name]
  if (!rec || rec.bootedAt) return false
  const prevCheck = rec.checkedAt
  rec.checkedAt = d.observedAt
  const afterSave = Date.parse(d.observedAt) >= Date.parse(cycle.serverSaveAt)
  if (d.status === 'offline') {
    if (afterSave) rec.detailOfflineAt ??= d.observedAt
    return false
  }
  if (d.status !== 'online') return false
  if (!afterSave) {
    rec.offlineAt = null
    rec.lastOfflineAt = null
    return false
  }
  if (!rec.detailOfflineAt) return false
  // Every detail read since detailOfflineAt was offline, so the previous one bounds the boot.
  rec.lastOfflineAt = prevCheck
  rec.bootedAt = d.observedAt
  rec.playersAtBoot = d.playersOnline
  rec.bootSource = 'world'
  return true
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

// ---- watch window -------------------------------------------------------------------------------

const MIN = 60_000
const DAY = 24 * 3_600_000
/** Don't declare done before this, so slow worlds that still read "online" can flip. */
export const SETTLE_MS = 15 * MIN
/** Stop watching this long after SS, whatever is still offline. */
export const DEADLINE_MS = 90 * MIN

/** The server-save date being watched at `now`, or null outside the watch window. */
export function watchDate(now: Date): string | null {
  const date = berlinDate(now)
  const ss = serverSaveAt(date).getTime()
  const t = now.getTime()
  return t >= ss && t <= ss + DEADLINE_MS ? date : null
}

/** The date whose cycle the site should see at `now`: today's from its server save on, else yesterday's. */
export function currentDate(now: Date): string {
  const today = berlinDate(now)
  if (now.getTime() >= serverSaveAt(today).getTime()) return today
  return berlinDate(new Date(serverSaveAt(today).getTime() - DAY))
}

// ---- shards ---------------------------------------------------------------------------------------

/** Server-save Workers, each watching its share of the worlds. */
export const SERVER_SAVE_SHARDS = 2

/** Name of the one Durable Object that holds the cycles (in the `server-save` Worker). */
export const SERVER_SAVE_STORE = 'server-save'

/** The worlds `shard` watches: every `shards`-th of the names in alphabetical order, so the shares stay even. */
export function shardWorlds(names: string[], shard: number, shards = SERVER_SAVE_SHARDS): Set<string> {
  return new Set([...names].sort().filter((_, i) => i % shards === shard))
}

// ---- one tick, in two steps -----------------------------------------------------------------------

/** What a shard should do after its world list is folded in: read these pages, or stop. */
export type TickPlan = { date: string; read: string[] } | { done: string }

/**
 * Step 1 of a shard's tick, run by the cycle's owner: fold the shard's share of the world list into
 * the cycle (`prior`, or a new one) and say which pages to read. Returns the cycle to store, or
 * null when nothing changed.
 */
export function planTick(
  prior: ServerSaveCycle | null,
  shard: number,
  snap: WorldSnapshot,
  now: Date,
  budget: number,
): { cycle: ServerSaveCycle | null; plan: TickPlan } {
  const date = watchDate(now)
  if (!date) return { cycle: null, plan: { done: 'outside window' } }
  if (prior?.complete) return { cycle: null, plan: { done: `${date} complete` } }
  const cycle = prior ?? newCycle(date, now)
  const mine = shardWorlds(
    snap.worlds.map((w) => w.name),
    shard,
  )
  observe(cycle, { ...snap, worlds: snap.worlds.filter((w) => mine.has(w.name)) })
  return { cycle, plan: { date, read: detailCandidates(cycle, budget, mine) } }
}

/** Step 2: fold the pages read into the cycle and settle it if done. Returns a line for the log. */
export function finishTick(cycle: ServerSaveCycle, pages: WorldDetail[], now: Date): string {
  const booted = pages.filter((d) => observeWorld(cycle, d)).map((d) => d.name)
  const pastDeadline = now.getTime() >= Date.parse(cycle.serverSaveAt) + DEADLINE_MS - MIN
  if (isSettled(cycle, now, SETTLE_MS) || pastDeadline) cycle.complete = true
  const offline = Object.values(cycle.worlds).filter((r) => r.offlineAt && !r.bootedAt).length
  return `${booted.length ? `page boots ${booted.join(', ')}; ` : ''}${offline} offline${cycle.complete ? ', complete' : ''}`
}
