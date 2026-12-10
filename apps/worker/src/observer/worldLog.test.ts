import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import worker from '../index'
import { EVENT_FRESH_MS, factsOf, forgetShared, forgetWritten, mergeShared, parseRange, parseWorlds, readLog, record, serverDay, sharedToday, TOUCH_MS } from './worldLog'

/** Enough of D1 for the world log, on bun's SQLite with the real migration. */
function memoryD1() {
  const db = new Database(':memory:')
  db.exec(readFileSync(`${import.meta.dir}/../../migrations/0001_world_log.sql`, 'utf8'))
  let writes = 0
  const prepare = (sql: string) => {
    const make = (args: unknown[]) => ({
      bind: (...a: unknown[]) => make(a),
      run: async () => {
        writes++
        const r = db.prepare(sql).run(...(args as never[]))
        return { meta: { changes: r.changes } }
      },
      all: async <T,>() => ({ results: db.prepare(sql).all(...(args as never[])) as T[] }),
    })
    return make([])
  }
  const d1 = {
    prepare,
    batch: async (stmts: { run: () => Promise<unknown> }[]) => Promise.all(stmts.map((s) => s.run())),
  }
  return { d1: d1 as unknown as D1Database, writes: () => writes, rows: () => db.prepare('SELECT * FROM world_log').all() as Record<string, unknown>[] }
}

const RAID = (category: string, announcementDate: string, subareaName: string | null = null) => ({
  raidId: 77,
  raidTypeId: 0,
  category,
  announcementDate,
  startDate: '2026-12-10T15:00:00Z',
  worldName: 'Deslumbra',
  areaName: 'Carlin',
  subareaName,
  ruleIds: ['secret-rule-guid'],
})
const ALL = {
  news: { newsNotifications: [], newsTickerNotifications: [] },
  characterBazaarNotification: [{ auctionId: 1, characterLevel: 300 }],
  events: [{ eventCategory: 'worldQuest', eventTitle: 'Rapid Respawn', eventSubtitle: 'Ends tomorrow' }],
  raidAnnouncements: [RAID('subareaRevealed', '2026-12-10T14:45:00Z', 'Fields of Glory'), RAID('areaRevealed', '2026-12-10T14:00:00Z')],
  miniWorldChanges: [{ notificationId: 5, world: 'Deslumbra', title: 'Fury Gates', body: 'In Thais.', ruleIds: ['x'] }],
}
// 2026-12-10 is CET: server save at 09:00Z.
const NOW = new Date('2026-12-10T14:50:00Z')

beforeEach(() => {
  forgetWritten()
  forgetShared()
})

describe('what is kept from an answer', () => {
  test('world facts only: no rule ids, no bazaar, stages in a fixed order', () => {
    const facts = factsOf('/Account/allNotifications', ALL)
    expect(facts.map((f) => [f.kind, f.world, f.id])).toEqual([
      ['event', '', 'rapid respawn'],
      ['raid', 'Deslumbra', '77'],
      ['mwc', 'Deslumbra', '5'],
    ])
    expect(JSON.stringify(facts)).not.toContain('ruleIds')
    expect(JSON.stringify(facts)).not.toContain('auctionId')
    const stages = facts[1]!.data as { category: string }[]
    expect(stages.map((s) => s.category)).toEqual(['areaRevealed', 'subareaRevealed'])
  })

  test('the single endpoints, and junk', () => {
    expect(factsOf('/Event', ALL.events).length).toBe(1)
    expect(factsOf('/Raids', ALL.raidAnnouncements).length).toBe(1)
    expect(factsOf('/MiniWorldChanges', ALL.miniWorldChanges).length).toBe(1)
    expect(factsOf('/Raids', [{ ...RAID('areaRevealed', 'x'), worldName: '../etc' }])).toEqual([])
    expect(factsOf('/Event', 'nope')).toEqual([])
    expect(factsOf('/News', ALL)).toEqual([])
  })
})

test('server day: from one server save to the next', () => {
  expect(serverDay(new Date('2026-12-10T08:59:00Z'))).toBe('2026-12-09')
  expect(serverDay(new Date('2026-12-10T09:00:00Z'))).toBe('2026-12-10')
  // CEST: server save at 08:00Z.
  expect(serverDay(new Date('2026-06-10T08:30:00Z'))).toBe('2026-06-10')
})

describe('record and read', () => {
  test('a fact is written once, again when it changes, touched at most every TOUCH_MS', async () => {
    const { d1, writes } = memoryD1()
    const env = { OBSERVER_DB: d1 }
    const facts = factsOf('/Account/allNotifications', ALL)
    expect(await record(env, facts, NOW)).toBe(3)
    expect(await record(env, facts, new Date(NOW.getTime() + 60_000))).toBe(0)
    const changed = factsOf('/Raids', [...ALL.raidAnnouncements, RAID('raidStarted', '2026-12-10T15:00:00Z', 'Fields of Glory')])
    expect(await record(env, changed, new Date(NOW.getTime() + 120_000))).toBe(1)
    expect(await record(env, facts.slice(0, 1), new Date(NOW.getTime() + TOUCH_MS + 1))).toBe(1)
    expect(writes()).toBe(5)

    const log = await readLog(env, '2026-12-10', '2026-12-10', 'Deslumbra')
    expect(log.map((e) => e.kind).sort()).toEqual(['event', 'mwc', 'raid'])
    const raid = log.find((e) => e.kind === 'raid')!
    expect((raid.data as unknown[]).length).toBe(3)
    expect(raid.firstSeen).toBe(NOW.toISOString())
    const event = log.find((e) => e.kind === 'event')!
    expect(event.lastSeen).toBe(new Date(NOW.getTime() + TOUCH_MS + 1).toISOString())
  })

  test('another world reads the events only', async () => {
    const { d1 } = memoryD1()
    const env = { OBSERVER_DB: d1 }
    await record(env, factsOf('/Account/allNotifications', ALL), NOW)
    expect((await readLog(env, '2026-12-01', '2026-12-31', 'Antica')).map((e) => e.kind)).toEqual(['event'])
    expect((await readLog(env, '2026-12-01', '2026-12-31', null)).map((e) => e.kind)).toEqual(['event'])
  })

  test('the range a read may ask for', () => {
    expect(parseRange(new URL('https://w/world-log?from=2026-12-01&to=2026-12-31&world=Deslumbra'))).toEqual({ from: '2026-12-01', to: '2026-12-31', world: 'Deslumbra' })
    expect(typeof parseRange(new URL('https://w/world-log?from=2026-01-01&to=2026-12-31'))).toBe('string')
    expect(typeof parseRange(new URL('https://w/world-log?from=2026-12-31&to=2026-12-01'))).toBe('string')
    expect(typeof parseRange(new URL('https://w/world-log?from=2026-12-01&world=x;drop'))).toBe('string')
  })
})

describe('merging the log into an answer', () => {
  const shared = (over: Partial<{ events: object[]; raidAnnouncements: object[]; miniWorldChanges: object[] }> = {}) => ({
    events: [],
    raidAnnouncements: [],
    miniWorldChanges: [],
    ...over,
  }) as Parameters<typeof mergeShared>[1]

  test('adds what the account missed, keeps its own as it is', () => {
    const own = { events: ALL.events, raidAnnouncements: ALL.raidAnnouncements, miniWorldChanges: [], news: ALL.news }
    const other = { ...RAID('areaRevealed', '2026-12-10T14:10:00Z'), raidId: 90, areaName: 'Thais', startDate: '2026-12-10T15:10:00Z', shared: true }
    const merged = mergeShared(own, shared({
      events: [{ eventTitle: 'Rapid Respawn', eventSubtitle: 'Ends today', shared: true }, { eventTitle: 'Double XP', shared: true }],
      raidAnnouncements: [{ ...ALL.raidAnnouncements[0], shared: true }, other],
      miniWorldChanges: [{ notificationId: 5, world: 'Deslumbra', title: 'Fury Gates', body: '', shared: true }],
    }))
    expect(merged.news).toBe(ALL.news)
    expect(merged.events.map((e) => (e as { eventTitle: string }).eventTitle)).toEqual(['Rapid Respawn', 'Double XP'])
    expect(merged.raidAnnouncements.map((r) => (r as { raidId: number }).raidId)).toEqual([77, 77, 90])
    expect(merged.miniWorldChanges.length).toBe(1)
  })

  test('the same raid under another id (same world, start and area) is not added twice', () => {
    const own = { raidAnnouncements: ALL.raidAnnouncements }
    const merged = mergeShared(own, shared({ raidAnnouncements: [{ ...RAID('areaRevealed', '2026-12-10T14:00:00Z'), raidId: 4242, shared: true }] }))
    expect(merged.raidAnnouncements.length).toBe(2)
  })

  test("today's log: events still on, and the asked worlds' raids and changes", async () => {
    const { d1 } = memoryD1()
    const env = { OBSERVER_DB: d1 }
    await record(env, factsOf('/Account/allNotifications', ALL), NOW)
    const later = new Date(NOW.getTime() + 60_000)
    const s = await sharedToday(env, ['Deslumbra'], later)
    expect([s.events.length, s.raidAnnouncements.length, s.miniWorldChanges.length]).toEqual([1, 2, 1])
    expect(s.raidAnnouncements.every((r) => r.shared === true)).toBe(true)
    forgetShared()
    const other = await sharedToday(env, ['Antica'], later)
    expect([other.events.length, other.raidAnnouncements.length]).toEqual([1, 0])
    forgetShared()
    // An event nobody reported for a while is over.
    expect((await sharedToday(env, [], new Date(NOW.getTime() + EVENT_FRESH_MS + 1))).events).toEqual([])
  })

  test('worlds asked for', () => {
    expect(parseWorlds('Deslumbra, Antica,x;drop,,Antica')).toEqual(['Deslumbra', 'Antica'])
  })
})

describe('through the proxy', () => {
  let fetchSpy: ReturnType<typeof spyOn> | undefined
  afterEach(() => fetchSpy?.mockRestore())

  test("an account's answer: logged as Observer sent it, merged with what others saw", async () => {
    const { d1, rows } = memoryD1()
    const env = { OBSERVER_DB: d1, SERVER_SAVE: {} as KVNamespace }
    const now = new Date()
    // Another player's poll saw a raid on Deslumbra (a region this account never explored).
    const other = { ...RAID('areaRevealed', now.toISOString()), raidId: 90, areaName: 'Thais', startDate: new Date(now.getTime() + 3_600_000).toISOString() }
    await record(env, factsOf('/Raids', [other]), now)
    const asked: string[] = []
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async (u: string) => {
      asked.push(u)
      return new Response(JSON.stringify(ALL), { headers: { 'content-type': 'application/json' } })
    }) as unknown as typeof fetch)
    const res = await worker.fetch(
      new Request('https://w/api/v1.0/Account/allNotifications?worlds=Deslumbra', { headers: { origin: 'http://localhost:5173', authorization: 'Bearer secret-token' } }),
      env,
    )
    expect(asked).toEqual(['https://observer.tibia.com/api/v1.0/Account/allNotifications'])
    expect(res.status).toBe(200)
    const body = (await res.json()) as Omit<typeof ALL, "raidAnnouncements"> & { raidAnnouncements: { raidId: number; shared?: boolean }[] }
    expect(body.characterBazaarNotification).toEqual(ALL.characterBazaarNotification)
    expect(body.raidAnnouncements.map((r) => [r.raidId, !!r.shared])).toEqual([
      [77, false],
      [77, false],
      [90, true],
    ])
    // The log has Observer's facts only: 3 from this answer and the other player's raid.
    expect(rows().length).toBe(4)
    expect(JSON.stringify(rows())).not.toContain('secret')
    expect(JSON.stringify(rows())).not.toContain('shared')
  })

  test('the shared answer and the log, without an account, from any origin', async () => {
    const { d1 } = memoryD1()
    const env = { OBSERVER_DB: d1, SERVER_SAVE: {} as KVNamespace }
    await record(env, factsOf('/Account/allNotifications', ALL), new Date())
    const res = await worker.fetch(new Request('https://w/api/v1.0/Shared/allNotifications?worlds=Deslumbra'), env)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const body = (await res.json()) as { raidAnnouncements: unknown[]; miniWorldChanges: unknown[] }
    expect([body.raidAnnouncements.length, body.miniWorldChanges.length]).toEqual([2, 1])
    const today = serverDay(new Date())
    const log = await worker.fetch(new Request(`https://w/api/v1.0/Shared/allNotificationsLog?from=${today}&to=${today}&world=Deslumbra`), env)
    expect(((await log.json()) as { entries: unknown[] }).entries.length).toBe(3)
    expect((await worker.fetch(new Request('https://w/api/v1.0/Shared/nope'), env)).status).toBe(404)
  })
})
