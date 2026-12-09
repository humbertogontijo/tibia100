import { expect, test } from 'bun:test'
import type { EventNotification } from '@tibia100/tibia-observer'
import type { EventEntry } from '@tibia100/shared/siteData'
import { eventCalendar } from './eventCalendar'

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
