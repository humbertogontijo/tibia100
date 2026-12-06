import { describe, expect, test } from 'bun:test'
import type { WorldSnapshot } from '@tibia100/server-save'
import { currentDate, tick, watchDate, type ServerSaveEnv } from './serverSave'
import worker from './worker'

function memoryEnv() {
  const data = new Map<string, string>()
  let puts = 0
  const kv = {
    async get(key: string, type?: string) {
      const v = data.get(key)
      return v == null ? null : type === 'json' ? JSON.parse(v) : v
    },
    async put(key: string, value: string) {
      puts++
      data.set(key, value)
    },
  }
  return { env: { SERVER_SAVE: kv as unknown as KVNamespace } satisfies ServerSaveEnv, data, puts: () => puts }
}

// 2026-12-07 is CET: server save at 09:00Z.
const at = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00Z`)
const snap = (hhmm: string, statuses: Record<string, 'online' | 'offline'>): (() => Promise<WorldSnapshot>) => async () => ({
  observedAt: at(hhmm).toISOString(),
  worlds: Object.entries(statuses).map(([name, status]) => ({ name, status, playersOnline: status === 'online' ? 10 : 0 })),
})

describe('window', () => {
  test('watches from 5 min before to 90 min after SS', () => {
    expect(watchDate(at('08:54'))).toBeNull()
    expect(watchDate(at('08:55'))).toBe('2026-12-07')
    expect(watchDate(at('10:30'))).toBe('2026-12-07')
    expect(watchDate(at('10:31'))).toBeNull()
  })
  test('latest is yesterday until the window opens', () => {
    expect(currentDate(at('08:00'))).toBe('2026-12-06')
    expect(currentDate(at('09:00'))).toBe('2026-12-07')
  })
})

describe('tick', () => {
  test('records offline and boot, skips repeated snapshots, completes', async () => {
    const { env, data, puts } = memoryEnv()
    expect(await tick(env, at('08:00'), snap('08:00', {}))).toBe('outside window')
    await tick(env, at('09:01'), snap('09:01', { Antica: 'offline', Bona: 'offline' }))
    expect(await tick(env, at('09:02'), snap('09:01', { Antica: 'offline', Bona: 'offline' }))).toContain('no new snapshot')
    expect(puts()).toBe(1)
    expect(await tick(env, at('09:05'), snap('09:05', { Antica: 'online', Bona: 'offline' }))).toContain('booted Antica')
    await tick(env, at('09:16'), snap('09:16', { Antica: 'online', Bona: 'online' }))
    const cycle = JSON.parse(data.get('cycle:2026-12-07')!)
    expect(cycle.complete).toBe(true)
    expect(cycle.worlds.Antica.bootedAt).toBe(at('09:05').toISOString())
    expect(cycle.worlds.Antica.lastOfflineAt).toBe(at('09:01').toISOString())
    expect(await tick(env, at('09:17'), snap('09:17', {}))).toContain('complete')
  })

  test('the deadline completes a cycle with worlds still offline', async () => {
    const { env, data } = memoryEnv()
    await tick(env, at('09:01'), snap('09:01', { Antica: 'offline' }))
    await tick(env, at('10:29'), snap('10:29', { Antica: 'offline' }))
    expect(JSON.parse(data.get('cycle:2026-12-07')!).complete).toBe(true)
  })
})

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
})
