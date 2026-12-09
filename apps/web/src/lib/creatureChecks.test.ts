import { expect, test } from 'bun:test'
import { bootAnchorMs, detectedBoot, eventRunAt, nextServerSaveMs, pickWorld, schedule, serverWallToMs, CREATURE_CHECKS, nextCheckMs, type ServerSaveData } from './creatureChecks'
test('CET/CEST wall clock', () => {
  expect(new Date(serverWallToMs({ year: 2026, month: 12, day: 4 }, { hour: 10, minute: 0, second: 0 })).toISOString()).toBe('2026-12-04T09:00:00.000Z')
  expect(new Date(serverWallToMs({ year: 2026, month: 7, day: 4 }, { hour: 10, minute: 0, second: 0 })).toISOString()).toBe('2026-07-04T08:00:00.000Z')
})
test('anchor + checks', () => {
  const now = Date.parse('2026-12-04T09:20:00Z') // 10:20 CET
  const boot = { hour: 10, minute: 2, second: 30 }
  const a = bootAnchorMs(boot, now)
  expect(new Date(a).toISOString()).toBe('2026-12-04T09:02:30.000Z')
  const jag = CREATURE_CHECKS.find((c) => c.id === 'mystic-jaguar')!
  expect(new Date(nextCheckMs(a, jag, now)).toISOString()).toBe('2026-12-04T09:27:30.000Z') // +10, +25
  const early = Date.parse('2026-12-04T08:00:00Z') // 09:00 CET → yesterday's boot
  expect(new Date(bootAnchorMs(boot, early)).toISOString()).toBe('2026-12-03T09:02:30.000Z')
  expect(new Date(nextServerSaveMs(now)).toISOString()).toBe('2026-12-05T09:00:00.000Z')
  const s = schedule(boot, now)
  expect(s.checks.length).toBe(4)
  expect(s.checks.every((c) => c.upcoming.every((t) => t <= s.untilMs && t >= now))).toBe(true)
  expect(schedule(boot, now, { events: new Set(['bewitched']) }).checks.length).toBe(5)
})

test('detectedBoot uses the current cycle only', () => {
  const data: ServerSaveData = {
    date: '2026-12-04',
    serverSaveAt: '2026-12-04T09:00:00.000Z',
    complete: true,
    worlds: {
      Antica: { offlineAt: '2026-12-04T09:00:40Z', lastOfflineAt: '2026-12-04T09:04:10Z', bootedAt: '2026-12-04T09:05:12Z' },
      Bona: { offlineAt: '2026-12-04T09:00:40Z', lastOfflineAt: '2026-12-04T09:00:40Z', bootedAt: null },
    },
  }
  const now = Date.parse('2026-12-04T12:00:00Z')
  const d = detectedBoot(data, 'Antica', now)!
  expect(d.boot).toEqual({ hour: 10, minute: 5, second: 12 }) // bootedAt 09:05:12Z = 10:05:12 CET, upper bound
  expect(new Date(d.toMs).toISOString()).toBe('2026-12-04T09:05:12.000Z')
  expect(detectedBoot(data, 'Bona', now)).toBeNull()
  expect(detectedBoot(data, 'Nowhere', now)).toBeNull()
  // Next day after SS: yesterday's data is stale. Before SS it's still the current cycle.
  expect(detectedBoot(data, 'Antica', Date.parse('2026-12-05T09:30:00Z'))).toBeNull()
  expect(detectedBoot(data, 'Antica', Date.parse('2026-12-05T08:30:00Z'))).not.toBeNull()
})

// TibiaWiki's "June 21st–25th", as the catalog carries it.
const BEWITCHED = [{ kind: 'fixed' as const, from: { month: 6, day: 21 }, to: { month: 6, day: 25 } }]

test('Bewitched: SS June 21 to SS June 25 (CEST, 08:00Z)', () => {
  const at = (iso: string) => eventRunAt(BEWITCHED, Date.parse(iso)) !== null
  expect(at('2027-06-21T07:59:59Z')).toBe(false)
  expect(at('2027-06-21T08:00:00Z')).toBe(true)
  expect(at('2027-06-24T23:00:00Z')).toBe(true)
  expect(at('2027-06-25T07:59:59Z')).toBe(true)
  expect(at('2027-06-25T08:00:00Z')).toBe(false)
  expect(at('2026-12-07T12:00:00Z')).toBe(false)
  expect(eventRunAt(BEWITCHED, Date.parse('2027-06-22T12:00:00Z'))).toEqual({
    startMs: Date.parse('2027-06-21T08:00:00Z'),
    endMs: Date.parse('2027-06-25T08:00:00Z'),
  })
})

test('a run across new year (Winterlight Solstice, CET 09:00Z)', () => {
  const winterlight = [{ kind: 'fixed' as const, from: { month: 12, day: 22 }, to: { month: 1, day: 10 } }]
  expect(eventRunAt(winterlight, Date.parse('2027-01-05T12:00:00Z'))).toEqual({
    startMs: Date.parse('2026-12-22T09:00:00Z'),
    endMs: Date.parse('2027-01-10T09:00:00Z'),
  })
  expect(eventRunAt(winterlight, Date.parse('2027-01-10T09:00:00Z'))).toBeNull()
})

test('the checker follows the saved world, else your first known one', () => {
  expect(pickWorld('Antica', ['Secura'], ['Antica', 'Secura'])).toBe('Antica')
  expect(pickWorld('', ['Zuna', 'Secura'], ['Antica', 'Secura'])).toBe('Secura')
  expect(pickWorld('', ['Zuna'], ['Antica'])).toBe('Zuna')
  expect(pickWorld('', [], ['Antica'])).toBe('')
})
