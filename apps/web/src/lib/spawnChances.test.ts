import { expect, test } from 'bun:test'
import type { SpawnChancesFile } from '@tibia100/shared/siteData'
import { acrossWorlds, chanceOn, forecast, gapShares, worldChances } from './spawnChances'

// Killed every 6 or 7 days, half each.
const respawn = { n: 100, window: [6, 6, 7] as [number, number, number], hazard: [0, 0, 0, 0, 0, 0.5, 1], tail: 0.1 }
const file: SpawnChancesFile = {
  source: 'test',
  asOf: '2026-12-08',
  monsters: { dharalion: respawn, 'the-old-whopper': respawn },
  names: { dharalion: 'Dharalion', 'the-old-whopper': 'The Old Whopper' },
  races: { Dharalion: 'dharalion', 'The Old Whopper': 'the-old-whopper' },
  // Dharalion in the 2026-12-03 file (killed 12-02); the Old Whopper not in a year.
  lastKill: { Antica: { dharalion: 5 } },
}
const keyOf = (name: string) => name.toLowerCase().replace(/ /g, '-')

test('chanceOn conditions on the days already known', () => {
  expect(chanceOn(respawn, 5, 6)).toBe(0.5)
  expect(chanceOn(respawn, 6, 7)).toBe(1)
  // Known only to day 4: day 6 is still 0.5, day 7 is half of the other half.
  expect(chanceOn(respawn, 4, 7)).toBe(0.5)
})

test('chances from the build alone', () => {
  // Server day 12-08: its kills go in the 12-09 file, 6 days after the 12-03 file.
  const { chances, asOf } = worldChances(file, 'Antica', '2026-12-08', null, keyOf)
  expect(asOf).toBe('2026-12-07')
  const d = chances.find((c) => c.key === 'dharalion')!
  expect(d).toMatchObject({ lastKill: '2026-12-02', daysSince: 6, chance: 0.5, phase: 'window' })
  expect(chances.find((c) => c.key === 'the-old-whopper')).toMatchObject({ lastKill: null, chance: 0.1, phase: 'unknown' })
})

test('newer kills read since the build count when it has every day since the build', () => {
  const recent = { date: '2026-12-09', from: '2026-12-01', kills: { Dharalion: '2026-12-09' } }
  const d = worldChances(file, 'Antica', '2026-12-09', recent, keyOf).chances.find((c) => c.key === 'dharalion')!
  expect(d).toMatchObject({ lastKill: '2026-12-08', daysSince: 1, chance: 0, phase: 'early' })
  // A gap in the days read (12-07 and 12-08 missing after a 12-06 build): the build's dates
  // stand, and the chance accounts for the days not seen.
  const older = { ...file, asOf: '2026-12-06', lastKill: { Antica: { dharalion: 3 } } }
  const g = worldChances(older, 'Antica', '2026-12-08', { date: '2026-12-09', from: '2026-12-09', kills: { Dharalion: '2026-12-09' } }, keyOf)
  expect(g.asOf).toBe('2026-12-05')
  expect(g.chances.find((c) => c.key === 'dharalion')).toMatchObject({ lastKill: '2026-12-02', daysSince: 6, chance: 0.5 })
})

test('forecast spreads the next kill over the days ahead', () => {
  const d = worldChances(file, 'Antica', '2026-12-08', null, keyOf).chances.find((c) => c.key === 'dharalion')!
  expect(forecast(d, 3)).toEqual([
    { day: 0, chance: 0.5, within: 0.5 },
    { day: 1, chance: 0.5, within: 1 },
    { day: 2, chance: 0, within: 1 },
  ])
})

test('gapShares: the share of gaps of each length', () => {
  expect(gapShares(respawn, 8)).toEqual([0, 0, 0, 0, 0, 0.5, 0.5, 0])
})

test('acrossWorlds: the boss on every world the build has', () => {
  const all = acrossWorlds(file, 'dharalion', '2026-12-08', ['Antica'])
  expect(all).toHaveLength(1)
  expect(all[0]).toMatchObject({ world: 'Antica', chance: { chance: 0.5, daysSince: 6 } })
})
