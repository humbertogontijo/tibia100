import { describe, expect, test } from 'bun:test'
import { newCycle, observe, type ServerSaveCycle } from '@tibia100/tibiadata'
import type { ServerSaveEnv } from './serverSave'
import worker from '../index'

function memoryEnv() {
  const data = new Map<string, string>()
  const kv = {
    async get(key: string, type?: string) {
      const v = data.get(key)
      return v == null ? null : type === 'json' ? JSON.parse(v) : v
    },
  }
  const cycles = new Map<string, ServerSaveCycle>()
  const stub = { cycle: async (date: string) => cycles.get(date) ?? null }
  const ns = { idFromName: (name: string) => name, get: () => stub }
  const env = { SERVER_SAVE: kv as unknown as KVNamespace, SERVER_SAVE_STORE: ns as unknown as ServerSaveEnv['SERVER_SAVE_STORE'] }
  return { env: env satisfies ServerSaveEnv, data, cycles }
}

const cycleWith = (world: string, complete: boolean): ServerSaveCycle => {
  const c = newCycle('2026-12-07', new Date('2026-12-07T09:00:00Z'))
  observe(c, { observedAt: '2026-12-07T09:01:00Z', worlds: [{ name: world, status: 'offline', playersOnline: 0 }] })
  return { ...c, complete }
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

  test('serves the store, falling back to KV; no cache while the cycle is open', async () => {
    const { env, data, cycles } = memoryEnv()
    cycles.set('2026-12-07', cycleWith('Antica', false))
    data.set('cycle:2026-12-07', JSON.stringify({ date: 'old KV copy, shadowed by the store' }))
    let res = await worker.fetch(new Request('https://w/server-save/2026-12-07'), env)
    expect(Object.keys(((await res.json()) as ServerSaveCycle).worlds)).toEqual(['Antica'])
    expect(res.headers.get('cache-control')).toBe('no-store')
    cycles.set('2026-12-07', cycleWith('Antica', true))
    res = await worker.fetch(new Request('https://w/server-save/2026-12-07'), env)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
  })
})
