import { expect, test } from 'bun:test'
import type { EventNotification } from '@tibia100/tibia-observer'
import type { EventEntry } from '@tibia100/shared/siteData'
import { eventCalendar, eventMonth } from './eventCalendar'

const ev = (key: string, name: string, from: [number, number], to: [number, number]): EventEntry => ({
  key,
  name,
  time: '',
  windows: [{ kind: 'fixed', from: { month: from[0], day: from[1] }, to: { month: to[0], day: to[1] } }],
})
const EVENTS: EventEntry[] = [
  ev('bewitched', 'Bewitched', [6, 21], [6, 25]),
  ev('lightbearer', 'The Lightbearer', [11, 11], [11, 15]),
  ev('winterlight', 'Winterlight Solstice', [12, 22], [1, 10]),
  { key: 'nimmersatt', name: "Nimmersatt's Lair", time: 'occurs every 6 months', windows: [] },
]
const obs = (eventTitle: string, eventSubtitle = ''): EventNotification => ({ eventCategory: 'worldQuest', eventTitle, eventSubtitle })
const keys = (rows: { key: string }[]) => rows.map((r) => r.key)
// 2026-12-09 12:00 UTC: after that day's server save.
const NOW = Date.parse('2026-12-09T12:00:00Z')

test('what is coming, soonest first, by the wiki dates', () => {
  const cal = eventCalendar(EVENTS, [], NOW)
  expect(keys(cal.now)).toEqual([])
  expect(keys(cal.upcoming)).toEqual(['winterlight', 'bewitched', 'lightbearer'])
  expect(keys(cal.undated)).toEqual(['nimmersatt'])
  expect(new Date(cal.upcoming[0]!.next!.startMs).toISOString()).toBe('2026-12-22T09:00:00.000Z')
})

test('a run that wraps the new year is on in January', () => {
  const cal = eventCalendar(EVENTS, [], Date.parse('2027-01-05T12:00:00Z'))
  expect(keys(cal.now)).toEqual(['winterlight'])
  expect(new Date(cal.now[0]!.run!.endMs).toISOString()).toBe('2027-01-10T09:00:00.000Z')
})

test('Observer decides what is on: moved events, undated ones, and ones we do not list', () => {
  const cal = eventCalendar(EVENTS, [obs('Bewitched', 'Starts today'), obs("Nimmersatt's Lair"), obs('Double XP and Skill')], NOW)
  expect(keys(cal.now)).toEqual(['bewitched', 'nimmersatt', 'obs:double xp and skill'])
  expect(cal.now[0]!.observer?.eventSubtitle).toBe('Starts today')
  expect(keys(cal.upcoming)).toEqual(['winterlight', 'lightbearer'])
  expect(keys(cal.undated)).toEqual([])
})

test('coming up: every event that starts on the soonest start day', () => {
  const events = [...EVENTS, ev('frost', 'Frost Fest', [12, 22], [12, 25])]
  const cal = eventCalendar(events, [], NOW)
  expect(keys(cal.next)).toEqual(['winterlight', 'frost'])
  expect(keys(cal.upcoming).slice(2)).toEqual(['bewitched', 'lightbearer'])
})

test('ended today: a run whose last server save was today', () => {
  expect(keys(eventCalendar(EVENTS, [], Date.parse('2026-11-15T12:00:00Z')).ended)).toEqual(['lightbearer'])
  expect(keys(eventCalendar(EVENTS, [], Date.parse('2026-11-16T12:00:00Z')).ended)).toEqual([])
  // Before that day's server save it is still on.
  expect(keys(eventCalendar(EVENTS, [], Date.parse('2026-11-15T08:00:00Z')).now)).toEqual(['lightbearer'])
})

test('a month: Monday-first weeks of server days, runs as bars', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  const weeks = eventMonth(EVENTS, eventCalendar(EVENTS, [obs('Double XP and Skill')], now), 2026, 12, now)
  expect(weeks.length).toBe(5)
  expect(weeks[0]!.days[0]!.date).toEqual({ year: 2026, month: 11, day: 30 })
  expect(weeks[0]!.days[0]!.inMonth).toBe(false)
  expect(weeks[4]!.days[6]!.date).toEqual({ year: 2027, month: 1, day: 3 })
  // Today: Thursday Dec 10, with Observer's undated event on it alone.
  const w2 = weeks[1]!
  expect(w2.days.findIndex((d) => d.today)).toBe(3)
  expect(w2.bars.map((b) => [b.key, b.from, b.to, b.live])).toEqual([['obs:double xp and skill', 3, 3, true]])
  // Winterlight from Dec 22 (Tuesday) runs past the month's end, carried on into the next week.
  const wl = weeks[3]!.bars.find((b) => b.key === 'winterlight')!
  expect([wl.from, wl.to, wl.starts, wl.ends]).toEqual([1, 6, true, false])
  const wl2 = weeks[4]!.bars.find((b) => b.key === 'winterlight')!
  expect([wl2.from, wl2.to, wl2.starts, wl2.ends]).toEqual([0, 6, false, false])
})

test('a run\'s last day is the day before the server save that ends it; overlaps get lanes', () => {
  const events = [ev('a', 'A', [6, 21], [6, 25]), ev('b', 'B', [6, 24], [6, 26]), ev('c', 'C', [6, 25], [6, 27])]
  const now = Date.parse('2026-06-01T12:00:00Z')
  const weeks = eventMonth(events, eventCalendar(events, [], now), 2026, 6, now)
  // June 22 2026 is a Monday; A covers 21 (Sunday, the week before) to 24.
  const w = weeks.find((x) => x.days[0]!.date.day === 22)!
  expect(w.bars.map((b) => [b.key, b.from, b.to, b.lane])).toEqual([
    ['a', 0, 2, 0],
    ['b', 2, 3, 1],
    ['c', 3, 4, 0],
  ])
  expect(w.lanes).toBe(2)
})

test('days Observer reported (the world log) show where the wiki dates do not', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  const d = (day: number) => ({ year: 2026, month: 12, day })
  const seen = [
    // Rapid Respawn, Dec 4-6: not a wiki event.
    ...[4, 5, 6].map((day) => ({ day: d(day), event: obs('Rapid Respawn', 'Ends soon') })),
    // Winterlight seen early, on Dec 21, the day before its wiki dates.
    { day: d(21), event: obs('Winterlight Solstice') },
    // And on its wiki days: nothing more to draw.
    { day: d(23), event: obs('Winterlight Solstice') },
  ]
  const weeks = eventMonth(EVENTS, eventCalendar(EVENTS, [], now), 2026, 12, now, seen)
  const rr = weeks[0]!.bars.find((b) => b.key === 'obs:rapid respawn')!
  expect([rr.from, rr.to, rr.starts, rr.ends, rr.live, rr.observer?.eventTitle]).toEqual([4, 6, true, true, false, 'Rapid Respawn'])
  expect(new Date(rr.run.startMs).toISOString()).toBe('2026-12-04T09:00:00.000Z')
  expect(new Date(rr.run.endMs).toISOString()).toBe('2026-12-07T09:00:00.000Z')
  const wl = weeks[3]!.bars.filter((b) => b.key === 'winterlight').map((b) => [b.from, b.to, !!b.observer])
  expect(wl).toEqual([
    [0, 0, true],
    [1, 6, false],
  ])
})
