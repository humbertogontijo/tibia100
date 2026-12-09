import { expect, test } from 'bun:test'
import { bossStats, daysBetween, gapsOf, isWorldSpawn } from './stats'

test('daysBetween', () => {
  expect(daysBetween('2026-10-30', '2026-11-02')).toBe(3)
})

test('gaps across a day without a file are dropped', () => {
  const dates = ['2026-10-20', '2026-10-21', '2026-10-22', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30']
  expect(gapsOf(dates, ['2026-10-20', '2026-10-22', '2026-10-28', '2026-10-30'])).toEqual([2, 2])
})

test('hazard: chance of a kill on day d given none before', () => {
  // 40 gaps of 6 days, 40 of 7, 20 of 12.
  const gaps = [...Array(40).fill(6), ...Array(40).fill(7), ...Array(20).fill(12)]
  const s = bossStats(gaps)
  expect(s.n).toBe(100)
  expect(s.window).toEqual([6, 7, 12])
  expect(s.hazard.slice(0, 6)).toEqual([0, 0, 0, 0, 0, 0.4])
  expect(s.hazard[6]).toBe(0.667) // 40 of the 60 left
  expect(s.hazard[11]).toBe(1) // the 20 left all at 12
  expect(s.hazard.length).toBe(12)
})

test('lever bosses (killed many times a day) are not world spawns', () => {
  const gaps = Array(60).fill(1)
  expect(isWorldSpawn(gaps, 4.2)).toBe(false)
  expect(isWorldSpawn(Array(60).fill(7), 1)).toBe(true)
  expect(isWorldSpawn(Array(10).fill(7), 1)).toBe(false)
})
