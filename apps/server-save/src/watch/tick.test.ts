import { describe, expect, test } from 'bun:test'
import { finishTick, planTick, watchDate, type ServerSaveCycle, type WorldDetail, type WorldSnapshot } from '@tibia100/tibiadata'
import { tick, type Store } from './tick'

/** The Durable Object's two steps over a Map, as ServerSaveStore runs them. */
function memoryStore() {
  const cycles = new Map<string, ServerSaveCycle>()
  const store: Store = {
    async foldList(shard, snap, nowIso, budget) {
      const now = new Date(nowIso)
      const date = watchDate(now)
      const { cycle, plan } = planTick(date ? (cycles.get(date) ?? null) : null, shard, snap, now, budget)
      if (cycle) cycles.set(cycle.date, structuredClone(cycle))
      return plan
    },
    async foldPages(date, pages, nowIso) {
      const cycle = cycles.get(date)!
      const line = finishTick(cycle, pages, new Date(nowIso))
      return `${date}: ${line}`
    },
  }
  return { store, cycle: () => cycles.get('2026-12-07')! }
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

describe('tick', () => {
  test('does nothing outside the window; rejects a bad shard', async () => {
    const { store } = memoryStore()
    expect(await tick(store, 0, at('08:00'), snap('08:00', {}), noPages)).toBe('outside window')
    expect(tick(store, 2, at('09:00'), snap('09:00', {}), noPages)).rejects.toThrow('bad SHARD')
  })

  test('each shard folds in and reads only its share of the worlds', async () => {
    const { store, cycle } = memoryStore()
    const list = snap('09:01', { Antica: 'offline', Bona: 'offline', Celesta: 'offline', Dia: 'offline' })
    const read: string[] = []
    await tick(store, 0, at('09:01'), list, pages('09:01', {}, read))
    expect(read).toEqual(['Antica', 'Celesta'])
    expect(Object.keys(cycle().worlds)).toEqual(['Antica', 'Celesta'])
    await tick(store, 1, at('09:01'), list, noPages)
    expect(Object.keys(cycle().worlds).sort()).toEqual(['Antica', 'Bona', 'Celesta', 'Dia'])
  })

  test('reads the page of every world still down, busy or not, and boots from whichever is first', async () => {
    const { store, cycle } = memoryStore()
    const read: string[] = []
    await tick(store, 0, at('09:01'), snap('09:01', { Antica: 'offline', Bona: 'offline', Celesta: 'offline' }), pages('09:01', { Antica: 'offline', Celesta: 'offline' }, read))
    expect(read.sort()).toEqual(['Antica', 'Celesta'])
    // (Bona is shard 1's.) 09:05: Antica's page is up before the list; Celesta's list flips first.
    expect(
      await tick(store, 0, at('09:05'), snap('09:05', { Antica: 'offline', Bona: 'offline', Celesta: 'online' }), pages('09:05', { Antica: 'online' })),
    ).toContain('page boots Antica')
    const { worlds } = cycle()
    expect(worlds.Antica).toMatchObject({ lastOfflineAt: at('09:01').toISOString(), bootedAt: at('09:05').toISOString(), bootSource: 'world' })
    expect(worlds.Celesta).toMatchObject({ bootedAt: at('09:05').toISOString(), bootSource: 'list' })
  })

  test('an empty world in a cached read from before SS is not taken as down', async () => {
    const { store, cycle } = memoryStore()
    expect(await tick(store, 0, at('08:59'), snap('08:59', {}), noPages)).toBe('outside window')
    // The first tick at SS still gets TibiaData's 08:59 scrape: the list calls empty Escura offline, its page online.
    await tick(store, 0, at('09:00'), snap('08:59', { Escura: 'offline' }), pages('08:59', { Escura: 'online' }))
    expect(cycle().worlds.Escura!.offlineAt).toBeNull()
  })

  test('completes after the settle window, or at the deadline with worlds still down', async () => {
    const { store, cycle } = memoryStore()
    await tick(store, 0, at('09:01'), snap('09:01', { Antica: 'offline' }), noPages)
    await tick(store, 0, at('09:16'), snap('09:16', { Antica: 'online' }), noPages)
    expect(cycle().complete).toBe(true)
    expect(await tick(store, 0, at('09:17'), snap('09:17', {}), noPages)).toContain('complete')
    const other = memoryStore()
    await tick(other.store, 0, at('09:01'), snap('09:01', { Antica: 'offline' }), noPages)
    await tick(other.store, 0, at('10:29'), snap('10:29', { Antica: 'offline' }), noPages)
    expect(other.cycle().complete).toBe(true)
  })
})
