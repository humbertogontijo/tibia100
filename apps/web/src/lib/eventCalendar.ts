/**
 * Our yearly events (TibiaWiki's dates, `catalog.event`) merged with what Observer says is on.
 *
 * Observer is the word on what runs right now: it covers CipSoft moving an event, the events the
 * wiki gives no fixed dates for, and the ones that aren't yearly at all (double XP, rapid respawn,
 * world quests). The wiki's dates give what's coming, which Observer doesn't know.
 */
import type { EventNotification } from '@tibia100/tibia-observer'
import { occurrencesInYear, type Occurrence, type ServerDate } from '@tibia100/shared/events'
import type { EventEntry } from '@tibia100/shared/siteData'
import { DEFAULT_BOOT, lastServerSaveMs, serverParts, serverWallToMs } from './monsterChecks'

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
  /** The last run that ended, by the wiki's dates. */
  last: Run | null
}

type EventCalendar = {
  /** On now: by Observer, or by the wiki's dates. */
  now: EventRow[]
  /** Not on, soonest first. */
  upcoming: EventRow[]
  /** The ones in `upcoming` that start on the soonest start day (several can start together). */
  next: EventRow[]
  /** Not on: ended at today's server save, by the wiki's dates. */
  ended: EventRow[]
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
export function eventRuns(entry: Pick<EventEntry, 'windows'>, nowMs: number): { run: Run | null; next: Run | null; last: Run | null } {
  if (!entry.windows.length) return { run: null, next: null, last: null }
  const { year } = serverParts(lastServerSaveMs(nowMs))
  const runs = [year - 1, year, year + 1]
    .flatMap((y) => occurrencesInYear(entry.windows, y))
    .map(toRun)
    .sort((a, b) => a.startMs - b.startMs)
  return {
    run: runs.find((r) => r.startMs <= nowMs && nowMs < r.endMs) ?? null,
    next: runs.find((r) => r.startMs > nowMs) ?? null,
    last: runs.filter((r) => r.endMs <= nowMs).at(-1) ?? null,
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
    if (!liveOnly.some((r) => r.key === key)) liveOnly.push({ key, name, entry: null, observer: n, run: null, next: null, last: null })
  }
  const rows: EventRow[] = events.map((entry) => ({
    key: entry.key,
    name: entry.name,
    entry,
    observer: reported.get(entry.key) ?? null,
    ...eventRuns(entry, nowMs),
  }))
  const on = (r: EventRow) => r.observer != null || r.run != null
  const upcoming = rows.filter((r) => !on(r) && r.next).sort((a, b) => a.next!.startMs - b.next!.startMs)
  const soonest = upcoming[0]?.next?.startMs
  const ss = lastServerSaveMs(nowMs)
  return {
    now: [...rows.filter(on), ...liveOnly],
    upcoming,
    // Every run starts at a server save, so the same start day is the same instant.
    next: upcoming.filter((r) => r.next!.startMs === soonest),
    ended: rows.filter((r) => !on(r) && r.last != null && r.last.endMs >= ss),
    undated: rows.filter((r) => !on(r) && !r.next),
  }
}

/** A day as a number (days since 1970), for day arithmetic without time zones. */
const dayNum = (d: ServerDate) => Math.round(Date.UTC(d.year, d.month - 1, d.day) / DAY_MS)
const fromDayNum = (n: number): ServerDate => {
  const x = new Date(n * DAY_MS)
  return { year: x.getUTCFullYear(), month: x.getUTCMonth() + 1, day: x.getUTCDate() }
}
const DAY_MS = 24 * 3600_000

type CalendarDay = { date: ServerDate; inMonth: boolean; today: boolean }

/** One week's piece of a run: columns `from`..`to` (0 = Monday), on row `lane`. */
export type CalendarBar = {
  key: string
  name: string
  run: Run
  from: number
  to: number
  lane: number
  /** The run starts in this week, at `from` (not carried over from the week before). */
  starts: boolean
  /** The run's last day is in this week, at `to`. */
  ends: boolean
  /** Observer reports it on. */
  live: boolean
  /** On these days by Observer's reports only, not the wiki's dates: what it said. */
  observer?: EventNotification
}

type CalendarWeek = { days: CalendarDay[]; bars: CalendarBar[]; lanes: number }

/** An event Observer reported on a server day (shared on Nostr by a player's Observer). */
type SeenEvent = { day: ServerDate; event: EventNotification }

function monthDays(year: number, month: number) {
  const first = dayNum({ year, month, day: 1 })
  const last = dayNum({ year: month === 12 ? year + 1 : year, month: month === 12 ? 1 : month + 1, day: 1 }) - 1
  const weekday = (n: number) => (new Date(n * DAY_MS).getUTCDay() + 6) % 7
  return { first, last, gridStart: first - weekday(first), gridEnd: last + (6 - weekday(last)) }
}

/** The first and last server days a month's calendar shows (whole weeks). */
export function monthGrid(year: number, month: number): { from: ServerDate; to: ServerDate } {
  const { gridStart, gridEnd } = monthDays(year, month)
  return { from: fromDayNum(gridStart), to: fromDayNum(gridEnd) }
}

/**
 * A month as Monday-first weeks of server days, each from its server save to the next, with the
 * events running on them. A run from the server save of day S to that of day E is on days S..E-1.
 * By the wiki's dates, plus the days Observer reported an event on (`seen`, shared on Nostr,
 * and what's on now) that those dates don't cover: moved, undated and unlisted events.
 */
export function eventMonth(
  events: readonly EventEntry[],
  cal: EventCalendar,
  year: number,
  month: number,
  nowMs: number,
  seen: readonly SeenEvent[] = [],
): CalendarWeek[] {
  const { first, last, gridStart, gridEnd } = monthDays(year, month)
  const todaySs = serverParts(lastServerSaveMs(nowMs))
  const today = dayNum(todaySs)
  const live = new Set(cal.now.filter((r) => r.observer).map((r) => r.key))

  type Span = { key: string; name: string; run: Run; s: number; e: number; live: boolean; observer?: EventNotification }
  const spans: Span[] = []
  for (const entry of events) {
    if (!entry.windows.length) continue
    for (const y of [year - 1, year, year + 1])
      for (const o of occurrencesInYear(entry.windows, y)) {
        const s = dayNum(o.start)
        const e = dayNum(o.end) - 1
        if (e < gridStart || s > gridEnd || e < s) continue
        spans.push({ key: entry.key, name: entry.name, run: toRun(o), s, e, live: live.has(entry.key) && s <= today && today <= e })
      }
  }
  // What Observer reported (shared on Nostr for the days past, and what's on now): on the days the wiki's
  // dates don't already show it.
  const observed = new Map<string, { name: string; days: Set<number>; n: EventNotification }>()
  const see = (key: string, name: string, n: EventNotification, d: number) => {
    if (d < gridStart || d > gridEnd) return
    const o = observed.get(key) ?? { name, days: new Set<number>(), n }
    o.days.add(d)
    observed.set(key, o)
  }
  for (const { day, event: n } of seen) {
    const entry = matchEvent(events, n)
    const name = n.eventTitle || n.eventSubtitle || String(n.eventCategory)
    see(entry?.key ?? `obs:${norm(name)}`, entry?.name ?? name, n, dayNum(day))
  }
  for (const r of cal.now) if (r.observer) see(r.key, r.name, r.observer, today)
  for (const [key, o] of observed) {
    const dated = spans.filter((sp) => sp.key === key)
    const days = [...o.days].filter((d) => !dated.some((sp) => sp.s <= d && d <= sp.e)).sort((a, b) => a - b)
    for (let i = 0; i < days.length; ) {
      let j = i
      while (j + 1 < days.length && days[j + 1] === days[j]! + 1) j++
      const s = days[i]!
      const e = days[j]!
      spans.push({
        key,
        name: o.name,
        run: { startMs: serverWallToMs(fromDayNum(s), DEFAULT_BOOT), endMs: serverWallToMs(fromDayNum(e + 1), DEFAULT_BOOT) },
        s,
        e,
        live: live.has(key) && s <= today && today <= e,
        observer: o.n,
      })
      i = j + 1
    }
  }
  // Earlier starts first, then longer: a run keeps its lane through a week where it can.
  spans.sort((a, b) => a.s - b.s || b.e - a.e || a.name.localeCompare(b.name))

  const weeks: CalendarWeek[] = []
  for (let w = gridStart; w <= gridEnd; w += 7) {
    const days = Array.from({ length: 7 }, (_, i) => ({ date: fromDayNum(w + i), inMonth: w + i >= first && w + i <= last, today: w + i === today }))
    const laneEnds: number[] = []
    const bars: CalendarBar[] = []
    for (const sp of spans) {
      if (sp.e < w || sp.s > w + 6) continue
      const from = Math.max(sp.s, w) - w
      const to = Math.min(sp.e, w + 6) - w
      let lane = laneEnds.findIndex((end) => end < from)
      if (lane < 0) lane = laneEnds.length
      laneEnds[lane] = to
      bars.push({ key: sp.key, name: sp.name, run: sp.run, from, to, lane, starts: sp.s >= w, ends: sp.e <= w + 6, live: sp.live, ...(sp.observer ? { observer: sp.observer } : {}) })
    }
    weeks.push({ days, bars, lanes: laneEnds.length })
  }
  return weeks
}
