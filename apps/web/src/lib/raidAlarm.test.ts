import { expect, test } from 'bun:test'
import type { WorldActivity } from '@tibia100/tibia-observer'
import { markSeen, qualifyingRaids, raidKey, type RaidRow } from './raidAlarm'

const raid = (raidId: string, missing: number): RaidRow => ({
  item: { key: `raid:${raidId}`, kind: 'raid', title: 'Raid announced', detail: '', topic: null, text: '', startsAt: null, raidId } as WorldActivity,
  offers: [],
  missing,
})

test('only raids with something missing, unless every raid is wanted', () => {
  const raids = [raid('1', 0), raid('2', 2)]
  expect(qualifyingRaids([{ world: 'Antica', mode: 'missing', raids }])).toEqual(['antica|2'])
  expect(qualifyingRaids([{ world: 'Antica', mode: 'all', raids }])).toEqual(['antica|1', 'antica|2'])
  expect(qualifyingRaids([{ world: 'Antica', mode: 'off', raids }])).toEqual([])
})

test('a raid several characters want is one raid', () => {
  const keys = qualifyingRaids([
    { world: 'Antica', mode: 'missing', raids: [raid('1', 1)] },
    { world: 'antica ', mode: 'all', raids: [raid('1', 0)] },
    { world: 'Bona', mode: 'all', raids: [raid('1', 0)] },
  ])
  expect(keys).toEqual(['antica|1', 'bona|1'])
})

test('a raid sounds once: the first time it qualifies', () => {
  const k = raidKey('Antica', '1')
  let { seen, fresh } = markSeen({}, qualifyingRaids([{ world: 'Antica', mode: 'missing', raids: [raid('1', 0)] }]), 1000)
  expect(fresh).toEqual([])
  // The subarea is revealed and a missing boss lives there.
  ;({ seen, fresh } = markSeen(seen, [k], 5000))
  expect(fresh).toEqual([k])
  const again = markSeen(seen, [k], 9000)
  expect(again.seen).toBe(seen)
  expect(again.fresh).toEqual([])
})

test('forgets raids after a day', () => {
  expect(markSeen({ 'antica|1': 0 }, [], 25 * 3600_000).seen).toEqual({})
})

test('a raid that ended (earlier today) never sounds', () => {
  const old = { ...raid('1', 2), item: { ...raid('1', 2).item, ended: true } }
  expect(qualifyingRaids([{ world: 'Antica', mode: 'all', raids: [old] }])).toEqual([])
})
