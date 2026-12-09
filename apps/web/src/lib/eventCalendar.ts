/**
 * Our yearly events (TibiaWiki's dates, `catalog.event`) merged with what Observer says is on.
 *
 * Observer is the word on what runs right now: it covers CipSoft moving an event, the events the
 * wiki gives no fixed dates for, and the ones that aren't yearly at all (double XP, rapid respawn,
 * world quests). The wiki's dates give what's coming, which Observer doesn't know.
 */
import type { EventNotification } from '@tibia100/tibia-observer'
import { occurrencesInYear, type Occurrence } from '@tibia100/shared/events'
import type { EventEntry } from '@tibia100/shared/siteData'
import { DEFAULT_BOOT, lastServerSaveMs, serverParts, serverWallToMs } from './creatureChecks'

export type Run = { startMs: number; endMs: number }

export type EventRow = {
  key: string
  name: string
  /** Ours, when it is one of the catalog's events. */
  entry: EventEntry | null
  /** What Observer reports about it, when it reports it on. */
  observer: EventNotification | null
  /** The run in progress by the wiki's dates. */
  run: Run | null
  /** The next run by the wiki's dates (when not on now). */
  next: Run | null
}

export type EventCalendar = {
  /** On now: by Observer, or by the wiki's dates. */
  now: EventRow[]
  /** Not on, soonest first. */
  upcoming: EventRow[]
  /** No fixed dates on the wiki and not on now. */
  undated: EventRow[]
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** The catalog event Observer's notification is about: its title or subtitle names it. */
function matchEvent(events: readonly EventEntry[], n: EventNotification): EventEntry | null {
  const text = ` ${norm(`${n.eventTitle ?? ''} ${n.eventSubtitle ?? ''}`)} `
  return events.find((e) => text.includes(` ${norm(e.name)} `)) ?? null
}

const toRun = (o: Occurrence): Run => ({ startMs: serverWallToMs(o.start, DEFAULT_BOOT), endMs: serverWallToMs(o.end, DEFAULT_BOOT) })

/** The run in progress at `nowMs` and the next one to start after it, by the wiki's dates. */
export function eventRuns(entry: Pick<EventEntry, 'windows'>, nowMs: number): { run: Run | null; next: Run | null } {
  if (!entry.windows.length) return { run: null, next: null }
  const { year } = serverParts(lastServerSaveMs(nowMs))
  const runs = [year - 1, year, year + 1]
    .flatMap((y) => occurrencesInYear(entry.windows, y))
    .map(toRun)
    .sort((a, b) => a.startMs - b.startMs)
  return {
    run: runs.find((r) => r.startMs <= nowMs && nowMs < r.endMs) ?? null,
    next: runs.find((r) => r.startMs > nowMs) ?? null,
  }
}

export function eventCalendar(events: readonly EventEntry[], observer: readonly EventNotification[], nowMs: number): EventCalendar {
  const reported = new Map<string, EventNotification>()
  const liveOnly: EventRow[] = []
  for (const n of observer) {
    const entry = matchEvent(events, n)
    if (entry) {
      if (!reported.has(entry.key)) reported.set(entry.key, n)
      continue
    }
    const name = n.eventTitle || n.eventSubtitle || String(n.eventCategory)
    const key = `obs:${norm(name)}`
    if (!liveOnly.some((r) => r.key === key)) liveOnly.push({ key, name, entry: null, observer: n, run: null, next: null })
  }
  const rows: EventRow[] = events.map((entry) => ({
    key: entry.key,
    name: entry.name,
    entry,
    observer: reported.get(entry.key) ?? null,
    ...eventRuns(entry, nowMs),
  }))
  const on = (r: EventRow) => r.observer != null || r.run != null
  return {
    now: [...rows.filter(on), ...liveOnly],
    upcoming: rows.filter((r) => !on(r) && r.next).sort((a, b) => a.next!.startMs - b.next!.startMs),
    undated: rows.filter((r) => !on(r) && !r.next),
  }
}
