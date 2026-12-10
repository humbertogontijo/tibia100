import { expect, test } from 'bun:test'
import { catchUp, MAX_MISSING_DAYS, MAX_DAYS, RECHECK_MS, type SavedKills } from './catchUp'
import { TIBIAMAPS_RAW, tibiamapsSource, type Fetcher } from './source'

const tracked = (race: string) => race === 'Dharalion' || race === 'Midnight Panther'
const day = (kills: Record<string, number>) => ({
  killstatistics: { world: 'Antica', entries: Object.entries(kills).map(([race, n]) => ({ race, last_day_killed: n, last_day_players_killed: 0 })) },
})

/** A fake raw.githubusercontent.com: `latest` and the day files; records what was asked. */
function server(latest: string, days: Record<string, Record<string, number> | 'error'>) {
  const asked: string[] = []
  const get: Fetcher = async (url) => {
    const path = url.slice(TIBIAMAPS_RAW.length + 1)
    asked.push(path)
    if (path === 'antica/latest.json') return new Response(`${latest}.json\n`)
    const d = days[path.slice('antica/'.length, -'.json'.length)]
    if (d === 'error') return new Response('', { status: 500 })
    return d ? Response.json(day(d)) : new Response('', { status: 404 })
  }
  return { get: tibiamapsSource(get), asked }
}

test('reads every day after the build, keeping the tracked races killed', async () => {
  const { get, asked } = server('2026-12-11', {
    '2026-12-10': { Dharalion: 1, Rat: 40 },
    '2026-12-11': { 'Midnight Panther': 2, Dharalion: 0 },
  })
  const got = await catchUp(null, 'Antica', '2026-12-09', tracked, get, 1000)
  expect(got).toEqual({ date: '2026-12-11', from: '2026-12-10', kills: { Dharalion: '2026-12-10', 'Midnight Panther': '2026-12-11' }, checkedAt: 1000 })
  expect(asked).toEqual(['antica/latest.json', 'antica/2026-12-10.json', 'antica/2026-12-11.json'])
})

test('later calls read only the new days, and not at all while recently checked', async () => {
  const saved: SavedKills = { date: '2026-12-10', from: '2026-12-10', kills: { Dharalion: '2026-12-10' }, checkedAt: 1000 }
  const quiet = server('2026-12-11', {})
  expect(await catchUp(saved, 'Antica', '2026-12-09', tracked, quiet.get, 1000 + RECHECK_MS - 1)).toEqual(saved)
  expect(quiet.asked).toEqual([])

  const { get, asked } = server('2026-12-11', { '2026-12-11': { Dharalion: 1 } })
  const got = await catchUp(saved, 'Antica', '2026-12-09', tracked, get, 1000 + RECHECK_MS)
  expect(got).toMatchObject({ date: '2026-12-11', from: '2026-12-10', kills: { Dharalion: '2026-12-11' } })
  expect(asked).toEqual(['antica/latest.json', 'antica/2026-12-11.json'])
})

test('a newer build keeps the saved days; one that leaves a gap starts over', async () => {
  const saved: SavedKills = { date: '2026-12-12', from: '2026-12-10', kills: { Dharalion: '2026-12-11' }, checkedAt: 0 }
  const kept = await catchUp(saved, 'Antica', '2026-12-11', tracked, server('2026-12-12', {}).get)
  expect(kept).toMatchObject({ date: '2026-12-12', from: '2026-12-10', kills: { Dharalion: '2026-12-11' } })
  // The saved days start after the build's next day: the days between were never read.
  const later = { ...saved, from: '2026-12-14', date: '2026-12-14' }
  const fresh = await catchUp(later, 'Antica', '2026-12-11', tracked, server('2026-12-11', {}).get)
  expect(fresh).toMatchObject({ date: '2026-12-11', from: '2026-12-12', kills: {} })
})

test('stops at the first failed day, so the days kept stay unbroken', async () => {
  const { get } = server('2026-12-13', { '2026-12-10': { Dharalion: 1 }, '2026-12-11': 'error', '2026-12-12': { 'Midnight Panther': 1 } })
  const got = await catchUp(null, 'Antica', '2026-12-09', tracked, get, 1000)
  expect(got).toEqual({ date: '2026-12-10', from: '2026-12-10', kills: { Dharalion: '2026-12-10' }, checkedAt: 0 })
})

test('a day with no file counts as read with no kills once a later day has one', async () => {
  const { get } = server('2026-12-11', { '2026-12-11': { Dharalion: 1 } })
  expect(await catchUp(null, 'Antica', '2026-12-09', tracked, get)).toMatchObject({ date: '2026-12-11', kills: { Dharalion: '2026-12-11' } })
  // The newest days missing: not counted yet, asked for again next time.
  const tail = server('2026-12-12', { '2026-12-10': { Dharalion: 1 } })
  expect(await catchUp(null, 'Antica', '2026-12-09', tracked, tail.get)).toMatchObject({ date: '2026-12-10', kills: { Dharalion: '2026-12-10' } })
})

test('a world whose days stopped (latest still moving) costs only a few reads', async () => {
  // Merged away on 10-22: the source keeps naming today as its latest, with no files since.
  const { get, asked } = server('2026-12-10', {})
  const got = await catchUp(null, 'Antica', '2026-10-22', tracked, get, 5)
  expect(got).toEqual({ date: '2026-10-22', from: '2026-10-23', kills: {}, checkedAt: 5 })
  expect(asked.length).toBeLessThanOrEqual(1 + MAX_MISSING_DAYS + 4)
})

test('a world the statistics lack, or a build too old, adds nothing', async () => {
  const none: Fetcher = async () => new Response('', { status: 404 })
  expect(await catchUp(null, 'Newworld', '2026-12-09', tracked, tibiamapsSource(none), 5)).toEqual({ date: '2026-12-09', from: '2026-12-10', kills: {}, checkedAt: 5 })
  const old = new Date(Date.parse('2026-12-09T00:00:00Z') - (MAX_DAYS + 1) * 86_400_000).toISOString().slice(0, 10)
  const { get, asked } = server('2026-12-09', {})
  expect(await catchUp(null, 'Antica', old, tracked, get)).toMatchObject({ date: old, kills: {} })
  expect(asked).toEqual(['antica/latest.json'])
})
