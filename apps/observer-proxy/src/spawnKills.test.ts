import { describe, expect, test } from 'bun:test'
import { BATCH, KILLS_KEY, LEGACY_KILLS_KEY, readKills, recordSpawnKills, worldKills, type Fetcher } from './spawnKills'
import type { ServerSaveEnv } from './serverSave'

function memoryEnv() {
  const data = new Map<string, string>()
  const kv = {
    async get(key: string, type?: string) {
      const v = data.get(key)
      return v == null ? null : type === 'json' ? JSON.parse(v) : v
    },
    async put(key: string, value: string) {
      data.set(key, value)
    },
  }
  return { env: { SERVER_SAVE: kv as unknown as KVNamespace } satisfies ServerSaveEnv, data }
}

/** Sorted as they are named, so the first batch is the first BATCH (with 'Gone' ahead of them). */
const WORLDS = Array.from({ length: BATCH + 5 }, (_, i) => `World${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`)

/** kill-stats serving `latest` and, per world, yesterday's kills. */
function source(latest: string, kills: Record<string, Record<string, number>>): { get: Fetcher; calls: string[] } {
  const calls: string[] = []
  const get: Fetcher = async (url) => {
    calls.push(url)
    if (url.endsWith('/antica/latest.json')) return new Response(`${latest}.json`)
    if (url.includes('tibiadata')) return Response.json({ worlds: { regular_worlds: [...WORLDS, 'Gone'].map((name) => ({ name, status: 'online' })) } })
    const world = decodeURIComponent(url.split('/').pop()!.replace(/\.json$/, ''))
    if (world === 'Gone') return new Response('404', { status: 404 })
    return Response.json(kills[world] ?? {})
  }
  return { get, calls }
}

// 2026-12-08, 08:00Z: after the day's kill statistics went up.
const now = new Date('2026-12-08T08:00:00Z')

describe('recordSpawnKills', () => {
  test('records a day in batches, only tracked bosses with kills', async () => {
    const { env } = memoryEnv()
    const src = source('2026-12-08', { [WORLDS[0]!]: { Dharalion: 1, Rat: 400, Ferumbras: 0 }, [WORLDS[BATCH + 1]!]: { Massacre: 1 } })
    expect(await recordSpawnKills(env, now, src.get)).toContain(`${BATCH}/${WORLDS.length + 1} worlds, 1 boss kills`)
    expect((await readKills(env)).date).toBeNull()
    expect(await recordSpawnKills(env, now, src.get)).toContain('done')
    const state = await readKills(env)
    expect(state).toMatchObject({ date: '2026-12-08', from: '2026-12-08', pending: null })
    expect(worldKills(state, WORLDS[0]!)).toEqual({ date: '2026-12-08', from: '2026-12-08', kills: { Dharalion: '2026-12-08' } })
    expect(state.worlds[WORLDS[BATCH + 1]!]).toEqual({ Massacre: '2026-12-08' })
    // Recorded: no more requests today.
    const before = src.calls.length
    expect(await recordSpawnKills(env, now, src.get)).toBe('2026-12-08 recorded')
    expect(src.calls.length).toBe(before)
  })

  test('waits for a newer day, and keeps the unbroken run', async () => {
    const { env, data } = memoryEnv()
    data.set(KILLS_KEY, JSON.stringify({ date: '2026-12-07', from: '2026-12-01', pending: null, worlds: { [WORLDS[0]!]: { Dharalion: '2026-12-01' } } }))
    expect(await recordSpawnKills(env, now, source('2026-12-07', {}).get)).toBe('2026-12-07 not newer than 2026-12-07')
    const src = source('2026-12-08', { [WORLDS[0]!]: { Dharalion: 1 } })
    await recordSpawnKills(env, now, src.get)
    await recordSpawnKills(env, now, src.get)
    expect(await readKills(env)).toMatchObject({ date: '2026-12-08', from: '2026-12-01', worlds: { [WORLDS[0]!]: { Dharalion: '2026-12-08' } } })
  })

  test('a skipped day starts a new run', async () => {
    const { env, data } = memoryEnv()
    data.set(KILLS_KEY, JSON.stringify({ date: '2026-12-05', from: '2026-12-01', pending: null, worlds: {} }))
    const src = source('2026-12-08', {})
    await recordSpawnKills(env, now, src.get)
    await recordSpawnKills(env, now, src.get)
    expect(await readKills(env)).toMatchObject({ date: '2026-12-08', from: '2026-12-08' })
  })
})

test('readKills falls back to the key from before the rename', async () => {
  const { env, data } = memoryEnv()
  const old = { date: '2026-12-07', from: '2026-12-01', pending: null, worlds: { Antica: { Dharalion: '2026-12-05' } } }
  data.set(LEGACY_KILLS_KEY, JSON.stringify(old))
  expect(await readKills(env)).toEqual(old)
  data.set(KILLS_KEY, JSON.stringify({ ...old, date: '2026-12-08' }))
  expect((await readKills(env)).date).toBe('2026-12-08')
})
