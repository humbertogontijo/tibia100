import { describe, expect, test } from 'bun:test'
import { occurrencesInYear, parseEventTime, wikiEvents } from './events'

const ymd = (o: { year: number; month: number; day: number }) =>
  `${o.year}-${String(o.month).padStart(2, '0')}-${String(o.day).padStart(2, '0')}`
const runs = (time: string, year: number) =>
  occurrencesInYear(parseEventTime(time), year).map((o) => `${ymd(o.start)}→${ymd(o.end)}`)

describe('parseEventTime', () => {
  test('one range within a month, with rewards', () => {
    expect(parseEventTime('June 21st–25th (+10 days of rewards)')).toEqual({
      windows: [{ kind: 'fixed', from: { month: 6, day: 21 }, to: { month: 6, day: 25 } }],
      rewardDays: 10,
    })
  })

  test('ranges across months and years', () => {
    expect(runs('January 14–February 12', 2026)).toEqual(['2026-01-14→2026-02-12'])
    expect(runs('January 07–January 10', 2026)).toEqual(['2026-01-07→2026-01-10'])
    expect(runs('December 22–January 10 (+7 days of rewards)', 2026)).toEqual(['2026-12-22→2027-01-10'])
  })

  test('two ranges a year, hyphen instead of en dash', () => {
    expect(runs('October 1st–8th and October 17th–24th (+7 days of rewards)', 2026)).toEqual([
      '2026-10-01→2026-10-08',
      '2026-10-17→2026-10-24',
    ])
    expect(runs('August 5th-12th (+7 days of rewards)', 2026)).toEqual(['2026-08-05→2026-08-12'])
  })

  test('the reward note in parentheses is not read as dates', () => {
    expect(runs('September 1st–7th (rewards till October 1st)', 2026)).toEqual(['2026-09-01→2026-09-07'])
  })

  test('nth weekday of each month (Orcsoberfest 2026: Mar 13–20, Oct 9–16)', () => {
    const text = 'From the second Friday until the third Friday of October and March (+following weekend of rewards)'
    expect(runs(text, 2026)).toEqual(['2026-03-13→2026-03-20', '2026-10-09→2026-10-16'])
  })

  test('no fixed dates', () => {
    expect(parseEventTime('occurs every 6 months').windows).toEqual([])
  })
})

test('wikiEvents reads the generated quests and adds the holidays', () => {
  const by = Object.fromEntries(wikiEvents().map((e) => [e.slug, e]))
  expect(runs(by.bewitched!.time, 2026)).toEqual(['2026-06-21→2026-06-25'])
  expect(by.christmas?.source).toBe('holiday')
  expect(by.mystic_jaguar).toBeUndefined()
})
