import { describe, expect, test } from 'bun:test'
import { HISTORY_KEY, recordBoosted, type Boosted } from './boosted'
import type { ServerSaveEnv } from './serverSave'
import worker from './worker'

function memoryEnv(initial?: unknown) {
  const data = new Map<string, string>()
  if (initial) data.set(HISTORY_KEY, JSON.stringify(initial))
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

// 2026-12-07 is CET: server save at 09:00Z.
const at = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00Z`)
const gives = (b: Boosted) => async () => b
const history = (data: Map<string, string>) => JSON.parse(data.get(HISTORY_KEY) ?? '[]')

describe('recordBoosted', () => {
  test('waits for TibiaData to refresh after server save', async () => {
    const { env, data } = memoryEnv()
    expect(await recordBoosted(env, at('09:10'), gives({ creature: 'Rat', boss: 'Ferumbras' }))).toBe('too early')
    expect(data.size).toBe(0)
  })

  test('records once per day', async () => {
    const { env, data } = memoryEnv()
    await recordBoosted(env, at('09:20'), gives({ creature: 'Rat', boss: 'Ferumbras' }))
    expect(await recordBoosted(env, at('09:21'), gives({ creature: 'Bat', boss: 'Morgaroth' }))).toBe('2026-12-07 recorded')
    expect(history(data)).toEqual([{ date: '2026-12-07', creature: 'Rat', boss: 'Ferumbras' }])
  })

  test("retries while the pair still equals yesterday's, then accepts it", async () => {
    const { env, data } = memoryEnv([{ date: '2026-12-06', creature: 'Rat', boss: 'Ferumbras' }])
    const same = gives({ creature: 'Rat', boss: 'Ferumbras' })
    expect(await recordBoosted(env, at('09:20'), same)).toContain('retrying')
    await recordBoosted(env, at('10:25'), same)
    expect(history(data)).toHaveLength(2)
  })

  test('serves the history to any origin', async () => {
    const { env } = memoryEnv([{ date: '2026-12-06', creature: 'Rat', boss: null }])
    const res = await worker.fetch(new Request('https://w.example/boosted/history'), env)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(await res.json()).toEqual([{ date: '2026-12-06', creature: 'Rat', boss: null }])
  })
})
