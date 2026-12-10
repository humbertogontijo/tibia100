/**
 * The world log: what Observer reports about the worlds (events, raids, mini world changes), kept
 * from the answers the proxy forwards. Every Tibia100 user with Observer linked polls through the
 * proxy, so together they cover the worlds they play on, and every region any of them explored
 * (an account's raid rules only cover its own). Today's log goes back out merged into each
 * account's answer (`mergeShared`) and as the shared answer for users without Observer
 * (`sharedToday`); the days past are read as they are (`readLog`).
 *
 * Only world facts are kept, picked field by field from Observer's answer: never the token, the
 * account's rules (`ruleIds`) or anything else about who asked. The facts come from Observer's
 * answer, not from the caller, so nobody can write to the log.
 *
 * D1 (`OBSERVER_DB`, the `tibia100-observer` database) keeps one row per fact per server day. A row is written when it is new, when
 * what Observer says about it changed, or (for `last_seen`) at most every {@link TOUCH_MS}; this
 * isolate also remembers what it wrote, so the minute-by-minute polls of every user cost nothing.
 */
import { berlinDate, serverSaveAt } from '@tibia100/tibiadata'

export type WorldLogEnv = { OBSERVER_DB?: D1Database }

export type LogKind = 'event' | 'raid' | 'mwc'

/** One fact: an event that is on, one raid (all its stages) or one mini world change. */
export type LogFact = { kind: LogKind; world: string; id: string; data: unknown }

export type LogEntry = { day: string; kind: LogKind; world: string; id: string; data: unknown; firstSeen: string; lastSeen: string }

const DAY = 24 * 3_600_000
/** How often a fact that didn't change gets its `last_seen` moved on. */
export const TOUCH_MS = 10 * 60_000
/** The most days one read returns. */
export const MAX_RANGE_DAYS = 62
/** Rows older than this go (each day's first tick). */
export const KEEP_DAYS = 400

/** The server day `now` falls in: from one server save to the next, named by its first. */
export function serverDay(now: Date): string {
  const today = berlinDate(now)
  if (now.getTime() >= serverSaveAt(today).getTime()) return today
  return berlinDate(new Date(serverSaveAt(today).getTime() - DAY))
}

const LOGGED: Record<string, 'all' | LogKind> = {
  '/account/allnotifications': 'all',
  '/event': 'event',
  '/raids': 'raid',
  '/miniworldchanges': 'mwc',
}

/** Whether the proxy should read this endpoint's answer for the log (path without the version prefix). */
export const isLogged = (path: string) => path.toLowerCase() in LOGGED

const WORLD = /^[A-Z][A-Za-z]{1,29}$/
const str = (v: unknown, max = 400) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const id = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, 64) : '')
const arr = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : [])
const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

function events(list: unknown): LogFact[] {
  const out = new Map<string, LogFact>()
  for (const e of arr(list)) {
    const data = { eventCategory: str(e.eventCategory, 64), eventTitle: str(e.eventTitle), eventSubtitle: str(e.eventSubtitle) }
    // By its title: the subtitle ("Starts today", "Ends tomorrow") changes from day to day.
    const key = norm(data.eventTitle || data.eventSubtitle || data.eventCategory).slice(0, 64)
    if (key && !out.has(key)) out.set(key, { kind: 'event', world: '', id: key, data })
  }
  return [...out.values()]
}

function raids(list: unknown): LogFact[] {
  const byRaid = new Map<string, Record<string, unknown>[]>()
  for (const r of arr(list)) {
    const world = str(r.worldName, 30)
    const raidId = id(r.raidId)
    if (!WORLD.test(world) || !raidId) continue
    const stage = {
      raidId: r.raidId,
      raidTypeId: num(r.raidTypeId),
      category: str(r.category, 32),
      announcementDate: str(r.announcementDate, 40),
      startDate: str(r.startDate, 40),
      worldName: world,
      areaName: str(r.areaName, 120),
      subareaName: str(r.subareaName, 120) || null,
    }
    const key = `${world}\n${raidId}`
    byRaid.set(key, [...(byRaid.get(key) ?? []), stage])
  }
  return [...byRaid].map(([key, stages]) => {
    const [world, raidId] = key.split('\n') as [string, string]
    // In a fixed order, so the same stages always read the same.
    stages.sort((a, b) => String(a.announcementDate).localeCompare(String(b.announcementDate)) || String(a.category).localeCompare(String(b.category)))
    return { kind: 'raid' as const, world, id: raidId, data: stages }
  })
}

function mwcs(list: unknown): LogFact[] {
  return arr(list).flatMap((m) => {
    const world = str(m.world, 30)
    const mid = id(m.notificationId)
    if (!WORLD.test(world) || !mid) return []
    return [{ kind: 'mwc' as const, world, id: mid, data: { notificationId: m.notificationId, world, title: str(m.title), body: str(m.body, 1000) } }]
  })
}

/** The world facts in Observer's answer to `path` (without the version prefix). */
export function factsOf(path: string, body: unknown): LogFact[] {
  const what = LOGGED[path.toLowerCase()]
  if (!what || body == null) return []
  if (what === 'event') return events(body)
  if (what === 'raid') return raids(body)
  if (what === 'mwc') return mwcs(body)
  const all = body as Record<string, unknown>
  return [...events(all.events), ...raids(all.raidAnnouncements), ...mwcs(all.miniWorldChanges)]
}

/** What this isolate last wrote per fact: the same again within TOUCH_MS needs no query. */
const written = new Map<string, { data: string; at: number }>()

const UPSERT = `INSERT INTO world_log (day, kind, world, id, data, first_seen, last_seen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
ON CONFLICT (day, kind, world, id) DO UPDATE SET data = excluded.data, last_seen = MAX(last_seen, excluded.last_seen)
WHERE data <> excluded.data OR excluded.last_seen - last_seen >= ${TOUCH_MS}`

/** Keeps `facts`, seen at `now`. Returns how many it sent to D1. */
export async function record(env: WorldLogEnv, facts: LogFact[], now: Date): Promise<number> {
  const db = env.OBSERVER_DB
  if (!db || !facts.length) return 0
  const day = serverDay(now)
  const at = now.getTime()
  if (written.size > 5000) written.clear()
  const keys: string[] = []
  const todo = facts.flatMap((f) => {
    const data = JSON.stringify(f.data)
    const key = `${day}|${f.kind}|${f.world}|${f.id}`
    const last = written.get(key)
    if (last && last.data === data && at - last.at < TOUCH_MS) return []
    written.set(key, { data, at })
    keys.push(key)
    return [db.prepare(UPSERT).bind(day, f.kind, f.world, f.id, data, at)]
  })
  if (!todo.length) return 0
  try {
    await db.batch(todo)
  } catch (err) {
    // Not written after all: the next poll tries again.
    for (const k of keys) written.delete(k)
    throw err
  }
  return todo.length
}

/** Forgets what this isolate wrote (tests). */
export const forgetWritten = () => written.clear()

type Row = { day: string; kind: LogKind; world: string; id: string; data: string; first_seen: number; last_seen: number }

/**
 * Events on the days `from`..`to`, and the raids and mini world changes of `world` (if given).
 * One query per world (events are world ''), each on the (world, day) index: it reads that world's
 * rows only, not every world's.
 */
export async function readLog(env: WorldLogEnv, from: string, to: string, world: string | null): Promise<LogEntry[]> {
  const db = env.OBSERVER_DB
  if (!db) return []
  const read = (w: string) =>
    db.prepare('SELECT day, kind, world, id, data, first_seen, last_seen FROM world_log WHERE world = ?1 AND day BETWEEN ?2 AND ?3').bind(w, from, to).all<Row>()
  const parts = await Promise.all(world ? [read(''), read(world)] : [read('')])
  return parts
    .flatMap((p) => p.results)
    .sort((a, b) => a.first_seen - b.first_seen)
    .map((r) => ({
      day: r.day,
      kind: r.kind,
      world: r.world,
      id: r.id,
      data: JSON.parse(r.data) as unknown,
      firstSeen: new Date(r.first_seen).toISOString(),
      lastSeen: new Date(r.last_seen).toISOString(),
    }))
}

/** Drops rows older than KEEP_DAYS. */
export async function prune(env: WorldLogEnv, now: Date): Promise<string> {
  if (!env.OBSERVER_DB) return 'no database'
  const before = new Date(now.getTime() - KEEP_DAYS * DAY).toISOString().slice(0, 10)
  const res = await env.OBSERVER_DB.prepare('DELETE FROM world_log WHERE day < ?1').bind(before).run()
  return `pruned ${res.meta.changes ?? 0} rows before ${before}`
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** `?from=YYYY-MM-DD&to=YYYY-MM-DD[&world=Name]` → the range, or why not. */
export function parseRange(url: URL): { from: string; to: string; world: string | null } | string {
  const from = url.searchParams.get('from') ?? ''
  const to = url.searchParams.get('to') ?? from
  const world = url.searchParams.get('world')
  if (!DATE.test(from) || !DATE.test(to)) return 'from and to are YYYY-MM-DD'
  const days = (Date.parse(to) - Date.parse(from)) / DAY
  if (!(days >= 0 && days < MAX_RANGE_DAYS)) return `at most ${MAX_RANGE_DAYS} days, from before to`
  if (world != null && !WORLD.test(world)) return 'unknown world'
  return { from, to, world }
}

// ---- the shared answer: today's log in Observer's own shape ------------------------------------

/** How long after it was last reported an event still counts as on (rows are touched every TOUCH_MS). */
export const EVENT_FRESH_MS = 25 * 60_000
/** How long this isolate reuses a read of today's log. */
const SHARED_TTL_MS = 30_000
/** The most worlds one shared answer covers. */
export const MAX_WORLDS = 20

type Obj = Record<string, unknown>
/** Today's world facts as Observer would list them, each marked `shared: true`. */
export type SharedNotifications = { events: Obj[]; raidAnnouncements: Obj[]; miniWorldChanges: Obj[] }

/** `A,B,C` → the valid world names, at most MAX_WORLDS. */
export const parseWorlds = (raw: string | null) =>
  [...new Set((raw ?? '').split(',').map((w) => w.trim()).filter((w) => WORLD.test(w)))].slice(0, MAX_WORLDS)

type SliceRow = { kind: LogKind; world: string; data: string; last_seen: number }

/**
 * Today's rows of one world ('' for the events), as this isolate last read them. Per world, not per
 * list of worlds: every account on a world shares one read every SHARED_TTL_MS.
 */
const sliceCache = new Map<string, { at: number; rows: Promise<SliceRow[]> }>()

function todaySlice(db: D1Database, day: string, world: string, nowMs: number): Promise<SliceRow[]> {
  const key = `${day}|${world}`
  const hit = sliceCache.get(key)
  if (hit && nowMs - hit.at < SHARED_TTL_MS) return hit.rows
  if (sliceCache.size > 1000) sliceCache.clear()
  const rows = db
    .prepare('SELECT kind, world, data, last_seen FROM world_log WHERE world = ?1 AND day = ?2')
    .bind(world, day)
    .all<SliceRow>()
    .then((r) => r.results)
  rows.catch(() => sliceCache.delete(key))
  sliceCache.set(key, { at: nowMs, rows })
  return rows
}

/** What the log has for today: every event still on, and the raids and mini world changes of `worlds`. */
export async function sharedToday(env: WorldLogEnv, worlds: string[], now: Date): Promise<SharedNotifications> {
  const out: SharedNotifications = { events: [], raidAnnouncements: [], miniWorldChanges: [] }
  const db = env.OBSERVER_DB
  if (!db) return out
  const day = serverDay(now)
  const slices = await Promise.all(['', ...new Set(worlds)].map((w) => todaySlice(db, day, w, now.getTime())))
  for (const r of slices.flat()) {
    const data = JSON.parse(r.data) as Obj | Obj[]
    if (r.kind === 'event') {
      if (now.getTime() - r.last_seen < EVENT_FRESH_MS) out.events.push({ ...(data as Obj), shared: true })
    } else if (r.kind === 'raid') out.raidAnnouncements.push(...(data as Obj[]).map((st) => ({ ...st, shared: true })))
    else out.miniWorldChanges.push({ ...(data as Obj), shared: true })
  }
  return out
}

/** The worlds an answer has raids or mini world changes on. */
export function worldsIn(all: Obj): string[] {
  return [
    ...arr(all.raidAnnouncements).map((r) => str(r.worldName, 30)),
    ...arr(all.miniWorldChanges).map((m) => str(m.world, 30)),
  ].filter((w) => WORLD.test(w))
}

/**
 * `own` (an account's answer) with what `shared` adds: events it doesn't list, and the raids and
 * mini world changes its rules didn't catch (another player explored that region, or has a rule
 * for that world). One raid is the same raid by its id or, should ids differ between accounts, by
 * its world, start and area.
 */
export function mergeShared<T extends Obj>(own: T, shared: SharedNotifications): T {
  const eventKey = (e: Obj) => norm(str(e.eventTitle) || str(e.eventSubtitle) || str(e.eventCategory))
  const ownEvents = arr(own.events)
  const events = new Set(ownEvents.map(eventKey))

  const ownRaids = arr(own.raidAnnouncements)
  const raidKeys = (r: Obj) => [`${str(r.worldName)}|id:${id(r.raidId)}`, `${str(r.worldName)}|at:${str(r.startDate)}|${norm(str(r.areaName))}`]
  const raids = new Set(ownRaids.flatMap(raidKeys))
  // A shared raid's stages come together (one log row); decide on the raid, not on each stage.
  const sharedRaids = new Map<string, Obj[]>()
  for (const s of shared.raidAnnouncements) {
    const k = `${str(s.worldName)}|${id(s.raidId)}`
    sharedRaids.set(k, [...(sharedRaids.get(k) ?? []), s])
  }
  const addRaids = [...sharedRaids.values()].filter((stages) => !stages.some((s) => raidKeys(s).some((k) => raids.has(k)))).flat()

  const ownMwcs = arr(own.miniWorldChanges)
  const mwcKeys = (m: Obj) => [`${str(m.world)}|id:${id(m.notificationId)}`, `${str(m.world)}|${norm(str(m.title))}`]
  const mwcs = new Set(ownMwcs.flatMap(mwcKeys))

  return {
    ...own,
    events: [...ownEvents, ...shared.events.filter((e) => !events.has(eventKey(e)))],
    raidAnnouncements: [...ownRaids, ...addRaids],
    miniWorldChanges: [...ownMwcs, ...shared.miniWorldChanges.filter((m) => !mwcKeys(m).some((k) => mwcs.has(k)))],
  }
}

/** Forgets the isolate's reads of today's log (tests). */
export const forgetShared = () => sliceCache.clear()
