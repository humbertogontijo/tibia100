import { describe, expect, it } from 'bun:test'
import { berlinDate, isSettled, newCycle, observe, parseWorldsResponse, planRun, serverSaveAt, type WorldSnapshot } from './watch'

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

describe('planRun', () => {
  const MIN = 60_000
  const opts = { maxLeadMs: 240 * MIN, maxLateMs: 60 * MIN }
  const none = () => false
  const at = (iso: string) => new Date(iso)

  it('waits for SS inside the lead window', () => {
    expect(planRun(at('2026-12-05T06:00:00Z'), none, opts)).toEqual({ action: 'watch', date: '2026-12-05' })
  })
  it('leaves SS beyond the lead window to a later run', () => {
    expect(planRun(at('2026-12-05T03:00:00Z'), none, opts)).toEqual({ action: 'later', date: '2026-12-05', leadMs: 360 * MIN })
    expect(planRun(at('2026-12-05T03:00:00Z'), none, { ...opts, force: true }).action).toBe('watch')
  })
  it('still watches shortly after SS', () => {
    expect(planRun(at('2026-12-05T09:30:00Z'), none, opts)).toEqual({ action: 'watch', date: '2026-12-05' })
  })
  it('flags a server save nobody watched (the 9h-late cron case)', () => {
    expect(planRun(at('2026-12-05T16:29:00Z'), none, opts)).toEqual({ action: 'missed', date: '2026-12-05' })
  })
  it('after a recorded SS, looks at tomorrow', () => {
    const rec = (d: string) => d === '2026-12-05'
    expect(planRun(at('2026-12-05T16:29:00Z'), rec, opts).action).toBe('later')
    expect(planRun(at('2026-12-05T09:30:00Z'), rec, opts)).toEqual({ action: 'done', date: '2026-12-05' })
    expect(planRun(at('2026-12-06T06:00:00Z'), rec, opts)).toEqual({ action: 'watch', date: '2026-12-06' })
  })
  it('crosses Berlin midnight correctly', () => {
    // 23:30Z on Dec 5 is 00:30 Dec 6 in Berlin: SS is today (Dec 6), 9.5h away.
    expect(planRun(at('2026-12-05T23:30:00Z'), none, opts)).toMatchObject({ action: 'later', date: '2026-12-06' })
  })
})
