import { expect, test } from 'bun:test'
import { bootAnchorMs, nextServerSaveMs, schedule, serverWallToMs, CREATURE_CHECKS, nextCheckMs } from './creatureChecks'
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
