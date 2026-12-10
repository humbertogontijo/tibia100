import { expect, test } from 'bun:test'
import { parseTibiamapsDay, TIBIAMAPS_RAW, tibiamapsSource } from './source'

test('parses a tibiamaps day file into the races killed', () => {
  const file = {
    killstatistics: {
      world: 'Antica',
      entries: [
        { race: 'Dharalion', last_day_killed: 1, last_day_players_killed: 0 },
        { race: 'Rat', last_day_killed: 0, last_day_players_killed: 3 },
      ],
    },
  }
  expect(parseTibiamapsDay(file)).toEqual({ world: 'Antica', kills: { Dharalion: 1 } })
  expect(parseTibiamapsDay({ nope: 1 })).toBeNull()
})

test('reads latest and days from the world folder', async () => {
  const asked: string[] = []
  const source = tibiamapsSource(async (url) => {
    asked.push(url.slice(TIBIAMAPS_RAW.length))
    if (url.endsWith('latest.json')) return new Response('2026-12-10.json\n')
    if (url.endsWith('2026-12-10.json')) return Response.json({ killstatistics: { world: 'Antica', entries: [] } })
    return new Response('', { status: 404 })
  })
  expect(await source.latest('Antica')).toBe('2026-12-10')
  expect(await source.day('Antica', '2026-12-10')).toEqual({})
  expect(await source.day('Antica', '2026-12-09')).toBeNull()
  expect(asked).toEqual(['/antica/latest.json', '/antica/2026-12-10.json', '/antica/2026-12-09.json'])
})
