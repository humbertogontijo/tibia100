/**
 * Yearly event windows (TibiaWiki's event dates, parsed by the wiki scraper's `events.ts`) and the
 * runs they give in a year. Shared by the catalog build and the site.
 *
 * Every range is server save to server save, the way CipSoft announces events: Bewitched "June
 * 21st–25th" runs from the server save of June 21 until the server save of June 25. So `to` is the
 * server save that ends it.
 */

export type MonthDay = { month: number; day: number }

/** One yearly window: fixed days, or "the 2nd Friday until the 3rd Friday" of a month. */
export type EventWindow =
  | { kind: 'fixed'; from: MonthDay; to: MonthDay }
  | { kind: 'weekday'; month: number; weekday: number; fromNth: number; toNth: number }

export type ServerDate = { year: number; month: number; day: number }

/** One run of an event: from the server save of `start` until the server save of `end`. */
export type Occurrence = { start: ServerDate; end: ServerDate }

/** Day of the month of the `nth` `weekday` (0 = Sunday) of `month`. */
function nthWeekday(year: number, month: number, weekday: number, nth: number): number {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  return 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7
}

/** The runs that start in `year` (a December–January window ends the next year). */
export function occurrencesInYear(windows: readonly EventWindow[], year: number): Occurrence[] {
  return windows.map((w) => {
    if (w.kind === 'weekday') {
      return {
        start: { year, month: w.month, day: nthWeekday(year, w.month, w.weekday, w.fromNth) },
        end: { year, month: w.month, day: nthWeekday(year, w.month, w.weekday, w.toNth) },
      }
    }
    const wraps = w.to.month < w.from.month
    return { start: { year, ...w.from }, end: { year: wraps ? year + 1 : year, ...w.to } }
  })
}

/**
 * The run in progress on server day `today` (a run is on from its start day's server save until
 * its end day's), or null. The caller checks the time of day around server save.
 */
export function occurrenceOn(windows: readonly EventWindow[], today: ServerDate): Occurrence | null {
  const n = (d: ServerDate) => d.year * 10_000 + d.month * 100 + d.day
  for (const year of [today.year - 1, today.year]) {
    for (const o of occurrencesInYear(windows, year)) if (n(o.start) <= n(today) && n(today) < n(o.end)) return o
  }
  return null
}
