import { describe, expect, it } from 'bun:test'
import {
  berlinDate,
  detailCandidates,
  isSettled,
  cycleKey,
  currentDate,
  mergeCycles,
  shardWorlds,
  watchDate,
  type ServerSaveCycle,
  newCycle,
  observe,
  observeWorld,
  parseWorldResponse,
  parseWorldsResponse,
  serverSaveAt,
  type WorldSnapshot,
} from './watch'

const snap = (observedAt: string, worlds: [string, 'online' | 'offline', number?][]): WorldSnapshot => ({
  observedAt,
  worlds: worlds.map(([name, status, playersOnline = 0]) => ({ name, status, playersOnline })),
})

describe('serverSaveAt', () => {
  it('is 09:00Z in winter (CET)', () => {
    expect(serverSaveAt('2026-12-04').toISOString()).toBe('2026-12-04T09:00:00.000Z')
  })
  it('is 08:00Z in summer (CEST)', () => {
    expect(serverSaveAt('2026-07-15').toISOString()).toBe('2026-07-15T08:00:00.000Z')
  })
  it('follows the DST switch days', () => {
    expect(serverSaveAt('2026-03-29').toISOString()).toBe('2026-03-29T08:00:00.000Z')
    expect(serverSaveAt('2026-10-25').toISOString()).toBe('2026-10-25T09:00:00.000Z')
  })
})

describe('berlinDate', () => {
  it('uses the Berlin calendar day', () => {
    expect(berlinDate(new Date('2026-12-04T23:30:00Z'))).toBe('2026-12-05')
  })
})

describe('observe', () => {
  it('records offline then the first online as the boot', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:57:00Z'))
    expect(observe(cycle, snap('2026-12-04T08:58:00Z', [['Antica', 'online', 900]]))).toEqual([])
    expect(observe(cycle, snap('2026-12-04T09:01:00Z', [['Antica', 'offline']]))).toEqual([])
    expect(observe(cycle, snap('2026-12-04T09:06:00Z', [['Antica', 'offline']]))).toEqual([])
    expect(observe(cycle, snap('2026-12-04T09:07:00Z', [['Antica', 'online', 12]]))).toEqual(['Antica'])
    expect(observe(cycle, snap('2026-12-04T09:08:00Z', [['Antica', 'online', 300]]))).toEqual([])
    expect(cycle.worlds.Antica).toEqual({
      offlineAt: '2026-12-04T09:01:00Z',
      lastOfflineAt: '2026-12-04T09:06:00Z',
      bootedAt: '2026-12-04T09:07:00Z',
      playersAtBoot: 12,
      playersBefore: 900,
      bootSource: 'list',
      detailOfflineAt: null,
      checkedAt: null,
    })
  })

  it('does not count a world online before SS as booted', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:50:00Z'))
    observe(cycle, snap('2026-12-04T08:58:00Z', [['Bona', 'online', 500]]))
    expect(cycle.worlds.Bona!.bootedAt).toBeNull()
  })

  it('ignores snapshots long before SS', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:00:00Z'))
    observe(cycle, snap('2026-12-04T08:30:00Z', [['Bona', 'offline']]))
    expect(cycle.worlds.Bona).toBeUndefined()
  })
})

const detail = (name: string, observedAt: string, status: 'online' | 'offline', playersOnline = 0) => ({ name, observedAt, status, playersOnline })

describe('detailCandidates', () => {
  it('picks every world down and not booted, least recently read first', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:57:00Z'))
    observe(cycle, snap('2026-12-04T08:58:00Z', [['Busy', 'online', 900], ['A', 'online', 30], ['Up', 'online', 5]]))
    observe(cycle, snap('2026-12-04T09:01:00Z', [['Busy', 'offline'], ['A', 'offline'], ['Empty', 'offline'], ['Up', 'online', 5]]))
    expect(detailCandidates(cycle, 10)).toEqual(['A', 'Busy', 'Empty'])
    observeWorld(cycle, detail('A', '2026-12-04T09:01:00Z', 'offline'))
    expect(detailCandidates(cycle, 2)).toEqual(['Busy', 'Empty'])
  })
})

describe('observeWorld', () => {
  it('needs the page to have read offline after SS before its online counts', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:57:00Z'))
    observe(cycle, snap('2026-12-04T09:01:00Z', [['A', 'offline']]))
    expect(observeWorld(cycle, detail('A', '2026-12-04T09:02:00Z', 'online'))).toBe(false)
    expect(cycle.worlds.A!.bootedAt).toBeNull()
    expect(observeWorld(cycle, detail('A', '2026-12-04T09:03:00Z', 'offline'))).toBe(false)
    expect(observeWorld(cycle, detail('A', '2026-12-04T09:06:00Z', 'online', 2))).toBe(true)
    expect(cycle.worlds.A).toMatchObject({ lastOfflineAt: '2026-12-04T09:03:00Z', bootedAt: '2026-12-04T09:06:00Z', playersAtBoot: 2, bootSource: 'world' })
  })

  it('drops a list offline from before SS when the page says online', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:55:00Z'))
    observe(cycle, snap('2026-12-04T08:56:00Z', [['E', 'offline']]))
    observeWorld(cycle, detail('E', '2026-12-04T08:56:30Z', 'online'))
    expect(cycle.worlds.E).toMatchObject({ offlineAt: null, lastOfflineAt: null, bootedAt: null })
  })

  it('ignores worlds already booted or never seen', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:57:00Z'))
    expect(observeWorld(cycle, detail('Nope', '2026-12-04T09:06:00Z', 'online'))).toBe(false)
  })
})

describe('parseWorldResponse', () => {
  it('reads TibiaData v5 /world/<name>', () => {
    expect(
      parseWorldResponse({
        world: { name: 'Escura', status: 'online', players_online: 0 },
        information: { timestamp: '2026-12-10T13:11:41Z' },
      }),
    ).toEqual({ name: 'Escura', observedAt: '2026-12-10T13:11:41.000Z', status: 'online', playersOnline: 0 })
  })
})

describe('window', () => {
  const at = (hhmm: string) => new Date(`2026-12-07T${hhmm}:00Z`)
  it('watches from 5 min before to 90 min after SS', () => {
    expect(watchDate(at('08:54'))).toBeNull()
    expect(watchDate(at('08:55'))).toBe('2026-12-07')
    expect(watchDate(at('10:30'))).toBe('2026-12-07')
    expect(watchDate(at('10:31'))).toBeNull()
  })
  it('latest is yesterday until the window opens', () => {
    expect(currentDate(at('08:00'))).toBe('2026-12-06')
    expect(currentDate(at('09:00'))).toBe('2026-12-07')
  })
})

describe('shards', () => {
  it('splits worlds evenly and stably by name', () => {
    const names = ['Dia', 'Antica', 'Celesta', 'Bona', 'Escura']
    expect([...shardWorlds(names, 0, 2)]).toEqual(['Antica', 'Celesta', 'Escura'])
    expect([...shardWorlds(names, 1, 2)]).toEqual(['Bona', 'Dia'])
    expect(cycleKey('2026-12-04', 1)).toBe('cycle:2026-12-04:1')
    expect(cycleKey('2026-12-04')).toBe('cycle:2026-12-04')
  })

  it('joins the parts; complete only when every part is', () => {
    const part = (updatedAt: string, complete: boolean, worlds: ServerSaveCycle['worlds']): ServerSaveCycle => ({
      ...newCycle('2026-12-04', new Date('2026-12-04T08:55:00Z')),
      updatedAt,
      complete,
      worlds,
    })
    const a = newCycle('2026-12-04', new Date('2026-12-04T08:55:00Z'))
    observe(a, snap('2026-12-04T09:01:00Z', [['Antica', 'offline'], ['Moved', 'offline']]))
    observe(a, snap('2026-12-04T09:06:00Z', [['Antica', 'online', 50], ['Moved', 'online', 1]]))
    const b = newCycle('2026-12-04', new Date('2026-12-04T08:55:00Z'))
    observe(b, snap('2026-12-04T09:01:00Z', [['Bona', 'offline'], ['Moved', 'offline']]))
    const merged = mergeCycles([part('2026-12-04T09:06:00Z', true, a.worlds), part('2026-12-04T09:07:00Z', false, b.worlds)])!
    expect(Object.keys(merged.worlds)).toEqual(['Antica', 'Bona', 'Moved'])
    expect(merged.worlds.Moved!.bootedAt).toBe('2026-12-04T09:06:00Z')
    expect(merged.updatedAt).toBe('2026-12-04T09:07:00Z')
    expect(merged.complete).toBe(false)
    expect(mergeCycles([part('x', true, {})], 2)!.complete).toBe(false)
    expect(mergeCycles([part('x', true, {}), part('y', true, {})], 2)!.complete).toBe(true)
    expect(mergeCycles([])).toBeNull()
  })
})

describe('isSettled', () => {
  it('waits for every offline world and the settle window', () => {
    const cycle = newCycle('2026-12-04', new Date('2026-12-04T08:57:00Z'))
    observe(cycle, snap('2026-12-04T09:01:00Z', [['A', 'offline'], ['B', 'offline']]))
    observe(cycle, snap('2026-12-04T09:05:00Z', [['A', 'online'], ['B', 'offline']]))
    expect(isSettled(cycle, new Date('2026-12-04T09:20:00Z'), 15 * 60_000)).toBe(false)
    observe(cycle, snap('2026-12-04T09:09:00Z', [['A', 'online'], ['B', 'online']]))
    expect(isSettled(cycle, new Date('2026-12-04T09:10:00Z'), 15 * 60_000)).toBe(false)
    expect(isSettled(cycle, new Date('2026-12-04T09:15:00Z'), 15 * 60_000)).toBe(true)
  })
})

describe('parseWorldsResponse', () => {
  it('reads TibiaData v5 /worlds', () => {
    const parsed = parseWorldsResponse({
      worlds: {
        regular_worlds: [
          { name: 'Antica', status: 'online', players_online: 946 },
          { name: 'Bona', status: 'offline', players_online: 0 },
        ],
      },
      information: { timestamp: '2026-12-04T21:58:22Z' },
    })
    expect(parsed).toEqual({
      observedAt: '2026-12-04T21:58:22.000Z',
      worlds: [
        { name: 'Antica', status: 'online', playersOnline: 946 },
        { name: 'Bona', status: 'offline', playersOnline: 0 },
      ],
    })
  })
})

