import { describe, expect, it } from 'bun:test'
import { latestTrainingReports, reportFor, storedAtReport, trainingEstimate, TRAINING_POOL_MAX_S } from './training'
import type { OfflineTrainingData } from './types'

const H = 3600
const rep = (p: Partial<OfflineTrainingData>): OfflineTrainingData => ({
  notificationId: 1,
  date: '2026-12-09T10:00:00Z',
  vocation: 'knight',
  timeLeftSeconds: 6 * H,
  poolIsGrowing: true,
  ...p,
})
const T0 = Date.parse('2026-12-09T10:00:00Z')

describe('storedAtReport', () => {
  it('reads filling reports either way Observer may mean them', () => {
    expect(storedAtReport({ timeLeftSeconds: 6 * H, poolIsGrowing: true })).toBe(6 * H)
    expect(storedAtReport({ timeLeftSeconds: H, poolIsGrowing: true })).toBe(11 * H)
    expect(storedAtReport({ timeLeftSeconds: 11 * H, poolIsGrowing: true })).toBe(11 * H)
    expect(storedAtReport({ timeLeftSeconds: H, poolIsGrowing: false })).toBe(H)
  })
})

describe('trainingEstimate', () => {
  it('fills from the report, up to 12 h', () => {
    const e = trainingEstimate(rep({}), T0 + 2 * H * 1000)
    expect(e).toMatchObject({ stored: 8 * H, filling: true, doneAt: T0 + 6 * H * 1000 })
    expect(trainingEstimate(rep({}), T0 + 10 * H * 1000)).toMatchObject({ stored: TRAINING_POOL_MAX_S, doneAt: null })
  })
  it('drains down to 0, then fills again', () => {
    const r = rep({ timeLeftSeconds: 6 * H, poolIsGrowing: false })
    expect(trainingEstimate(r, T0 + H * 1000)).toMatchObject({ stored: 5 * H, filling: false, doneAt: T0 + 6 * H * 1000 })
    expect(trainingEstimate(r, T0 + 7 * H * 1000)).toMatchObject({ stored: 0, doneAt: null })
    expect(trainingEstimate(rep({ timeLeftSeconds: 0, poolIsGrowing: false }), T0 + H * 1000)).toMatchObject({ stored: H, filling: true })
  })
})

describe('reports', () => {
  it('keeps the newest per vocation', () => {
    const old = rep({ notificationId: 1 })
    const knight = rep({ notificationId: 2, date: '2026-12-09T12:00:00Z' })
    const druid = rep({ notificationId: 3, vocation: 'druid' })
    expect(latestTrainingReports([old], [knight, druid])).toEqual([knight, druid])
  })
  it('belongs to a character only when no other tracked one shares its vocation', () => {
    const reports = [rep({})]
    expect(reportFor(reports, 'Knight', ['knight', 'druid'])).toBe(reports[0]!)
    expect(reportFor(reports, 'knight', ['knight', 'knight'])).toBeNull()
    expect(reportFor(reports, 'knight', [])).toBeNull()
  })
})
