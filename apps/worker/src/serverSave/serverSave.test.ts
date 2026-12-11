import { describe, expect, test } from 'bun:test'
import { newCycle, observe } from '@tibia100/tibiadata'
import type { ServerSaveEnv } from './serverSave'
import worker from '../index'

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

describe('GET /server-save', () => {
  test('serves a recorded cycle to any origin', async () => {
    const { env, data } = memoryEnv()
    data.set('cycle:2026-12-07', JSON.stringify({ date: '2026-12-07' }))
    const res = await worker.fetch(new Request('https://w/server-save/2026-12-07', { headers: { origin: 'https://anything.example' } }), env)
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(((await res.json()) as { date: string }).date).toBe('2026-12-07')
    expect((await worker.fetch(new Request('https://w/server-save/2026-12-08'), env)).status).toBe(404)
    expect((await worker.fetch(new Request('https://w/server-save/x;drop'), env)).status).toBe(404)
  })

  test('joins the shard parts of a cycle', async () => {
    const { env, data } = memoryEnv()
    const part = (shard: number, world: string) => {
      const c = newCycle('2026-12-07', new Date('2026-12-07T08:55:00Z'))
      observe(c, { observedAt: '2026-12-07T09:01:00Z', worlds: [{ name: world, status: 'offline', playersOnline: 0 }] })
      data.set(`cycle:2026-12-07:${shard}`, JSON.stringify(c))
    }
    part(0, 'Antica')
    part(1, 'Bona')
    data.set('cycle:2026-12-07', JSON.stringify({ date: 'old single key, shadowed' }))
    const body = (await (await worker.fetch(new Request('https://w/server-save/2026-12-07'), env)).json()) as { worlds: object; complete: boolean }
    expect(Object.keys(body.worlds)).toEqual(['Antica', 'Bona'])
    expect(body.complete).toBe(false)
  })
})
