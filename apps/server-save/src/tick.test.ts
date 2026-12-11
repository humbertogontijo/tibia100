import { describe, expect, test } from 'bun:test'
import type { WorldDetail, WorldSnapshot } from '@tibia100/tibiadata'
import { tick } from './tick'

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
  return { env: { SERVER_SAVE: kv as unknown as KVNamespace }, data }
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
const part = (data: Map<string, string>, shard: number) => JSON.parse(data.get(`cycle:2026-12-07:${shard}`)!)

describe('tick', () => {
  test('does nothing outside the window; rejects a bad shard', async () => {
    const { env } = memoryEnv()
    expect(await tick(env, 0, at('08:00'), snap('08:00', {}), noPages)).toBe('outside window')
    expect(tick(env, 2, at('09:00'), snap('09:00', {}), noPages)).rejects.toThrow('bad SHARD')
  })

  test('each shard keeps only its share of the worlds', async () => {
    const { env, data } = memoryEnv()
    const list = snap('09:01', { Antica: 'offline', Bona: 'offline', Celesta: 'offline', Dia: 'offline' })
    await tick(env, 0, at('09:01'), list, noPages)
    await tick(env, 1, at('09:01'), list, noPages)
    expect(Object.keys(part(data, 0).worlds)).toEqual(['Antica', 'Celesta'])
    expect(Object.keys(part(data, 1).worlds)).toEqual(['Bona', 'Dia'])
  })

  test('reads the page of every world still down, busy or not, and boots from whichever is first', async () => {
    const { env, data } = memoryEnv()
    const read: string[] = []
    await tick(env, 0, at('09:01'), snap('09:01', { Antica: 'offline', Bona: 'offline', Celesta: 'offline' }), pages('09:01', { Antica: 'offline', Celesta: 'offline' }, read))
    expect(read.sort()).toEqual(['Antica', 'Celesta'])
    // (Bona is shard 1's.) 09:05: Antica's page is up before the list; Celesta's list flips first.
    expect(
      await tick(env, 0, at('09:05'), snap('09:05', { Antica: 'offline', Bona: 'offline', Celesta: 'online' }), pages('09:05', { Antica: 'online' })),
    ).toContain('booted Celesta, Antica')
    const { worlds } = part(data, 0)
    expect(worlds.Antica).toMatchObject({ lastOfflineAt: at('09:01').toISOString(), bootedAt: at('09:05').toISOString(), bootSource: 'world' })
    expect(worlds.Celesta).toMatchObject({ bootedAt: at('09:05').toISOString(), bootSource: 'list' })
  })

  test('an empty world in a cached read from before SS is not taken as down', async () => {
    const { env, data } = memoryEnv()
    expect(await tick(env, 0, at('08:59'), snap('08:59', {}), noPages)).toBe('outside window')
    // The first tick at SS still gets TibiaData's 08:59 scrape: the list calls empty Escura offline, its page online.
    await tick(env, 0, at('09:00'), snap('08:59', { Escura: 'offline' }), pages('08:59', { Escura: 'online' }))
    expect(part(data, 0).worlds.Escura.offlineAt).toBeNull()
  })

  test('completes after the settle window, or at the deadline with worlds still down', async () => {
    const { env, data } = memoryEnv()
    await tick(env, 0, at('09:01'), snap('09:01', { Antica: 'offline' }), noPages)
    await tick(env, 0, at('09:16'), snap('09:16', { Antica: 'online' }), noPages)
    expect(part(data, 0).complete).toBe(true)
    expect(await tick(env, 0, at('09:17'), snap('09:17', {}), noPages)).toContain('complete')
    await tick(env, 1, at('09:01'), snap('09:01', { Bona: 'offline' }), noPages)
    await tick(env, 1, at('10:29'), snap('10:29', { Bona: 'offline' }), noPages)
    expect(part(data, 1).complete).toBe(true)
  })
})
