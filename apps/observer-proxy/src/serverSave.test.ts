import { describe, expect, test } from 'bun:test'
import type { WorldDetail, WorldSnapshot } from '@tibia100/tibiadata'
import { currentDate, serverSaveBusy, tick, watchDate, type ServerSaveEnv } from './serverSave'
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
const snap =
  (hhmm: string, statuses: Record<string, 'online' | 'offline'>, players = 500): (() => Promise<WorldSnapshot>) =>
  async () => ({
    observedAt: at(hhmm).toISOString(),
    worlds: Object.entries(statuses).map(([name, status]) => ({ name, status, playersOnline: status === 'online' ? players : 0 })),
  })
/** World pages: name → status at that read; a name left out throws, as a failed fetch would. */
const pages =
  (hhmm: string, statuses: Record<string, 'online' | 'offline'>, read: string[] = []) =>
  async (name: string): Promise<WorldDetail> => {
    read.push(name)
    const status = statuses[name]
    if (!status) throw new Error(`no page for ${name}`)
    return { name, observedAt: at(hhmm).toISOString(), status, playersOnline: status === 'online' ? 1 : 0 }
  }
const noPages = pages('00:00', {})

describe('window', () => {
  test('watches from 5 min before to 90 min after SS', () => {
    expect(watchDate(at('08:54'))).toBeNull()
    expect(watchDate(at('08:55'))).toBe('2026-12-07')
    expect(watchDate(at('10:30'))).toBe('2026-12-07')
    expect(watchDate(at('10:31'))).toBeNull()
  })
  test('spawn kills pause from the window start to 30 min after SS', () => {
    expect(serverSaveBusy(at('08:54'))).toBe(false)
    expect(serverSaveBusy(at('08:55'))).toBe(true)
    expect(serverSaveBusy(at('09:30'))).toBe(true)
    expect(serverSaveBusy(at('09:31'))).toBe(false)
  })
  test('latest is yesterday until the window opens', () => {
    expect(currentDate(at('08:00'))).toBe('2026-12-06')
    expect(currentDate(at('09:00'))).toBe('2026-12-07')
  })
})

describe('tick', () => {
  test('records offline and boot, skips repeated snapshots, completes', async () => {
    const { env, data, puts } = memoryEnv()
    expect(await tick(env, at('08:00'), snap('08:00', {}), noPages)).toBe('outside window')
    await tick(env, at('08:58'), snap('08:58', { Antica: 'online', Bona: 'online' }), noPages)
    await tick(env, at('09:01'), snap('09:01', { Antica: 'offline', Bona: 'offline' }), noPages)
    expect(await tick(env, at('09:02'), snap('09:01', { Antica: 'offline', Bona: 'offline' }), noPages)).toContain('no new snapshot')
    expect(puts()).toBe(2)
    expect(await tick(env, at('09:05'), snap('09:05', { Antica: 'online', Bona: 'offline' }), noPages)).toContain('booted Antica')
    await tick(env, at('09:16'), snap('09:16', { Antica: 'online', Bona: 'online' }), noPages)
    const cycle = JSON.parse(data.get('cycle:2026-12-07')!)
    expect(cycle.complete).toBe(true)
    expect(cycle.worlds.Antica.bootedAt).toBe(at('09:05').toISOString())
    expect(cycle.worlds.Antica.lastOfflineAt).toBe(at('09:01').toISOString())
    expect(await tick(env, at('09:17'), snap('09:17', {}), noPages)).toContain('complete')
  })

  test('an empty world boots when its own page says so, not when a player logs in', async () => {
    const { env, data } = memoryEnv()
    const read: string[] = []
    // Escura is empty: the list already calls it offline before SS. Its page says online, so that reading is dropped.
    await tick(env, at('08:56'), snap('08:56', { Antica: 'online', Escura: 'offline' }), pages('08:56', { Escura: 'online' }, read))
    expect(read).toEqual(['Escura'])
    let cycle = JSON.parse(data.get('cycle:2026-12-07')!)
    expect(cycle.worlds.Escura.offlineAt).toBeNull()
    // During SS the page reads offline too; busy Antica is left to the list.
    read.length = 0
    await tick(env, at('09:01'), snap('09:01', { Antica: 'offline', Escura: 'offline' }), pages('09:01', { Escura: 'offline' }, read))
    expect(read).toEqual(['Escura'])
    await tick(env, at('09:04'), snap('09:04', { Antica: 'offline', Escura: 'offline' }), pages('09:04', { Escura: 'offline' }))
    // Booted at 09:05 with nobody on: the list still says offline, the page says online.
    expect(
      await tick(env, at('09:05'), snap('09:05', { Antica: 'online', Escura: 'offline' }), pages('09:05', { Escura: 'online' })),
    ).toContain('booted Antica, Escura')
    cycle = JSON.parse(data.get('cycle:2026-12-07')!)
    expect(cycle.worlds.Escura).toMatchObject({
      lastOfflineAt: at('09:04').toISOString(),
      bootedAt: at('09:05').toISOString(),
      bootSource: 'world',
      detailOfflineAt: at('09:01').toISOString(),
    })
    expect(cycle.worlds.Antica.bootSource).toBe('list')
  })

  test('a failed page read leaves the world to the list', async () => {
    const { env, data } = memoryEnv()
    await tick(env, at('09:01'), snap('09:01', { Bona: 'offline' }), noPages)
    expect(await tick(env, at('09:02'), snap('09:02', { Bona: 'online' }, 3), noPages)).toContain('booted Bona')
    expect(JSON.parse(data.get('cycle:2026-12-07')!).worlds.Bona.bootSource).toBe('list')
  })

  test('the deadline completes a cycle with worlds still offline', async () => {
    const { env, data } = memoryEnv()
    await tick(env, at('09:01'), snap('09:01', { Antica: 'offline' }), noPages)
    await tick(env, at('10:29'), snap('10:29', { Antica: 'offline' }), noPages)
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
