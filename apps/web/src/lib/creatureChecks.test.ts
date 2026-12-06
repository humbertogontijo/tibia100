import { expect, test } from 'bun:test'
import { bootAnchorMs, detectedBoot, nextServerSaveMs, schedule, serverWallToMs, CREATURE_CHECKS, nextCheckMs, type ServerSaveData } from './creatureChecks'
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
  expect(d.boot).toEqual({ hour: 10, minute: 4, second: 10 }) // 09:04:10Z = 10:04:10 CET, lower bound
  expect(new Date(d.toMs).toISOString()).toBe('2026-12-04T09:05:12.000Z')
  expect(detectedBoot(data, 'Bona', now)).toBeNull()
  expect(detectedBoot(data, 'Nowhere', now)).toBeNull()
  // Next day after SS: yesterday's data is stale. Before SS it's still the current cycle.
  expect(detectedBoot(data, 'Antica', Date.parse('2026-12-05T09:30:00Z'))).toBeNull()
  expect(detectedBoot(data, 'Antica', Date.parse('2026-12-05T08:30:00Z'))).not.toBeNull()
  expect(detectedBoot({ ...data, missed: true }, 'Antica', now)).toBeNull()
})
