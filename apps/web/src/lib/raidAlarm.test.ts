import { expect, test } from 'bun:test'
import type { WorldActivity } from '@tibia100/tibia-observer'
import { markSeen, type RaidRow } from './raidAlarm'

const raid = (raidId: string, missing: number): RaidRow => ({
  item: { key: `raid:${raidId}`, kind: 'raid', title: 'Raid announced', detail: '', topic: null, text: '', startsAt: null, raidId } as WorldActivity,
  offers: [],
  missing,
})

test('only raids with something missing, unless every raid is wanted', () => {
  const rows = [raid('1', 0), raid('2', 2)]
  expect(markSeen({}, rows, 'missing', 1000)).toEqual({ seen: { '2': 1000 }, fresh: ['2'] })
  expect(markSeen({}, rows, 'all', 1000)).toEqual({ seen: { '1': 1000, '2': 1000 }, fresh: ['1', '2'] })
  expect(markSeen({}, rows, 'off', 1000)).toEqual({ seen: {}, fresh: [] })
})

test('a raid sounds once: the first time it qualifies', () => {
  let { seen, fresh } = markSeen({}, [raid('1', 0)], 'missing', 1000)
  expect(fresh).toEqual([])
  // The subarea is revealed and a missing boss lives there.
  ;({ seen, fresh } = markSeen(seen, [raid('1', 1)], 'missing', 5000))
  expect(fresh).toEqual(['1'])
  const again = markSeen(seen, [raid('1', 1)], 'missing', 9000)
  expect(again.seen).toBe(seen)
  expect(again.fresh).toEqual([])
})

test('forgets raids after a day', () => {
  expect(markSeen({ '1': 0 }, [], 'missing', 25 * 3600_000).seen).toEqual({})
})

test('a raid that ended (earlier today) never sounds', () => {
  const old = { ...raid('1', 2), item: { ...raid('1', 2).item, ended: true } }
  expect(markSeen({}, [old], 'all', 1000).fresh).toEqual([])
})
