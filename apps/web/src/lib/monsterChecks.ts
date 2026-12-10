/**
 * Monster check schedule: some rare spawns can only appear at fixed intervals after the server
 * boots (after the daily server save at 10:00 CET/CEST). Knowing the boot time gives every check.
 *
 * Times are kept in server time (Europe/Berlin wall clock) so a boot time means the same thing in
 * every viewer's timezone; the UI shows the resulting instants in the viewer's local time.
 */

import { occurrenceOn, type EventWindow } from '@tibia100/shared/events'
import type { Metric } from '../data/catalog'

export const SERVER_TIMEZONE = 'Europe/Berlin'

export type BootTime = { hour: number; minute: number; second: number }

export type MonsterCheck = {
  id: string
  name: string
  /** Minutes after server boot until the first check. */
  startOffsetMinutes: number
  /** Minutes between checks. */
  intervalMinutes: number
  /** Seasonal: only listed while this event (catalog event key) is on. */
  event?: string
  /** Monsters shown for the check (cycled when several). */
  sprites?: readonly string[]
  /** What its card opens when the creature is in neither the bestiary nor the bosstiary (a catalog
   * entry by list and key): the Mystic Jaguar, tamed, its mount. */
  opens?: { metric: Metric; key: string }
}

export const MONSTER_CHECKS: readonly MonsterCheck[] = [
  { id: 'mystic-jaguar', name: 'Mystic Jaguar', startOffsetMinutes: 10, intervalMinutes: 15, opens: { metric: 'mount', key: '1721' } },
  {
    id: 'hive',
    name: 'Hive',
    startOffsetMinutes: 0,
    intervalMinutes: 15,
    sprites: ['Chopper', 'Shadowstalker', 'Mindmasher', 'Rotspit', 'Maw', 'Fleshslicer'],
  },
  { id: 'mawhawk', name: 'Mawhawk', startOffsetMinutes: 0, intervalMinutes: 10 },
  { id: 'albino-dragon', name: 'Albino Dragon', startOffsetMinutes: 10, intervalMinutes: 30 },
  { id: 'banelord', name: 'Bane Lord', startOffsetMinutes: 0, intervalMinutes: 25, event: 'bewitched' },
]

export const DEFAULT_BOOT: BootTime = { hour: 10, minute: 0, second: 0 }

const TIME_RE = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/

export function parseBootTime(raw: string): BootTime | null {
  const m = raw.trim().match(TIME_RE)
  if (!m) return null
  const [hour, minute, second] = [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)]
  if (hour > 23 || minute > 59 || second > 59) return null
  return { hour, minute, second }
}

export function formatBootTime(t: BootTime): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(t.hour)}:${p(t.minute)}:${p(t.second)}`
}

// ---- server-timezone arithmetic -------------------------------------------------------------

type YMD = { year: number; month: number; day: number }

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: SERVER_TIMEZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
})

/** Server wall-clock parts of an instant. */
export function serverParts(ms: number): YMD & BootTime {
  const get = (type: string, parts: Intl.DateTimeFormatPart[]) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0)
  const parts = partsFmt.formatToParts(new Date(ms))
  return {
    year: get('year', parts),
    month: get('month', parts),
    day: get('day', parts),
    hour: get('hour', parts) % 24,
    minute: get('minute', parts),
    second: get('second', parts),
  }
}

/** UTC instant of a server wall-clock time (handles CET/CEST). */
export function serverWallToMs(d: YMD, t: BootTime): number {
  const naive = Date.UTC(d.year, d.month - 1, d.day, t.hour, t.minute, t.second)
  // Offset at (approximately) that instant; a second pass settles DST edges.
  let ms = naive
  for (let i = 0; i < 2; i++) {
    const p = serverParts(ms)
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
    ms = naive - (asUtc - ms)
  }
  return ms
}

const addDays = (d: YMD, n: number): YMD => {
  const x = new Date(Date.UTC(d.year, d.month - 1, d.day + n))
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
}

/** Most recent boot instant at or before `nowMs`. */
export function bootAnchorMs(boot: BootTime, nowMs: number): number {
  const today = serverParts(nowMs)
  const at = serverWallToMs(today, boot)
  return at <= nowMs ? at : serverWallToMs(addDays(today, -1), boot)
}

/** The next server save (10:00 server time) after `nowMs`: checks are listed up to it. */
export function nextServerSaveMs(nowMs: number): number {
  const today = serverParts(nowMs)
  const at = serverWallToMs(today, DEFAULT_BOOT)
  return at > nowMs ? at : serverWallToMs(addDays(today, 1), DEFAULT_BOOT)
}

// ---- schedule -------------------------------------------------------------------------------

export function nextCheckMs(anchorMs: number, check: MonsterCheck, nowMs: number): number {
  const first = anchorMs + check.startOffsetMinutes * 60_000
  if (nowMs <= first) return first
  const interval = check.intervalMinutes * 60_000
  return first + Math.ceil((nowMs - first) / interval) * interval
}

export function checkTimes(anchorMs: number, check: MonsterCheck, fromMs: number, untilMs: number): number[] {
  const out: number[] = []
  for (let t = nextCheckMs(anchorMs, check, fromMs); t <= untilMs; t += check.intervalMinutes * 60_000) out.push(t)
  return out
}

export type ScheduledCheck = { check: MonsterCheck; nextMs: number; upcoming: number[] }

export function schedule(
  boot: BootTime,
  nowMs: number,
  options: { events?: ReadonlySet<string> } = {},
): { anchorMs: number; untilMs: number; checks: ScheduledCheck[] } {
  const anchorMs = bootAnchorMs(boot, nowMs)
  const untilMs = nextServerSaveMs(nowMs)
  const checks = MONSTER_CHECKS.filter((c) => !c.event || options.events?.has(c.event))
    .map((check) => {
      const upcoming = checkTimes(anchorMs, check, nowMs, untilMs)
      return { check, nextMs: upcoming[0] ?? nextCheckMs(anchorMs, check, nowMs), upcoming }
    })
    .sort((a, b) => a.nextMs - b.nextMs)
  return { anchorMs, untilMs, checks }
}

// ---- detected boots (recorded by the server-save watcher in the Tibia100 Worker) -------------

export type ServerSaveWorld = { offlineAt: string | null; lastOfflineAt: string | null; bootedAt: string | null }

/** Shape of the Worker's `/server-save/latest` (fields the site reads). */
export type ServerSaveData = {
  date: string
  serverSaveAt: string
  complete: boolean
  worlds: Record<string, ServerSaveWorld>
}

export type DetectedBoot = {
  boot: BootTime
  /** First time it was seen online again: the boot happened at or before this. */
  toMs: number
}

/** The most recent server save (10:00 server time) at or before `nowMs`. */
export function lastServerSaveMs(nowMs: number): number {
  return bootAnchorMs(DEFAULT_BOOT, nowMs)
}

/**
 * The boot the watcher saw for `world` in the current server-save cycle, or null when the data
 * is from an earlier cycle or the world hasn't been seen coming back yet.
 *
 * The watcher only knows the boot fell in (lastOfflineAt, bootedAt], both TibiaData scrape
 * timestamps (it re-reads tibia.com about once a minute). We count checks from bootedAt: the
 * world was already up when TibiaData saw it online, so every listed check has happened by the
 * time its countdown ends. Arriving a little after the real spawn is harmless (the monster
 * stays), while standing on the spot too early can block it. We use TibiaData's timestamp rather
 * than our own fetch time, which can be up to a minute later because TibiaData caches.
 */
export function detectedBoot(data: ServerSaveData | null, world: string, nowMs: number): DetectedBoot | null {
  if (!data || !world) return null
  if (Date.parse(data.serverSaveAt) !== lastServerSaveMs(nowMs)) return null
  const rec = data.worlds[world]
  if (!rec?.bootedAt) return null
  const toMs = Date.parse(rec.bootedAt)
  const { hour, minute, second } = serverParts(toMs)
  return { boot: { hour, minute, second }, toMs }
}

// ---- which world ---------------------------------------------------------------------------

/**
 * The world the checker follows: the one saved, else the first of your worlds the server list
 * knows, else your first. '' when there is none.
 */
export function pickWorld(saved: string, myWorlds: readonly string[], allWorlds: readonly string[]): string {
  return saved || myWorlds.find((w) => allWorlds.includes(w)) || myWorlds[0] || ''
}

// ---- seasonal events ------------------------------------------------------------------------

/**
 * The run of an event (its yearly `windows` from the catalog, TibiaWiki's dates) in progress at
 * `nowMs`, as instants: from the server save of its first day until the server save of its last
 * (Bewitched "June 21st–25th": SS June 21 to SS June 25). Null when it isn't on. CipSoft can move
 * an event; Observer and the manual switch cover that.
 */
export function eventRunAt(windows: readonly EventWindow[], nowMs: number): { startMs: number; endMs: number } | null {
  // The server day: the date of the latest server save.
  const { year, month, day } = serverParts(lastServerSaveMs(nowMs))
  const run = occurrenceOn(windows, { year, month, day })
  return run ? { startMs: serverWallToMs(run.start, DEFAULT_BOOT), endMs: serverWallToMs(run.end, DEFAULT_BOOT) } : null
}
