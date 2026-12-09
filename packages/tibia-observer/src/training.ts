/**
 * Offline training pool estimates from Observer's training reports.
 *
 * Observer only reports thresholds crossed (the ones a training rule asks for: 6 h stored, full,
 * 6 h left, 1 h left, empty), each with the time left then and whether the pool is filling or
 * draining. Between reports the pool moves one second per second, in that direction, between 0 and
 * 12 h. So this is an estimate: training that stops early (logging in from the bed) only shows at
 * the next report.
 *
 * A report names the vocation, not the character. It belongs to a character when that's the only
 * one with a training rule of that vocation.
 */
import type { OfflineTrainingData } from './types'

export const TRAINING_POOL_MAX_S = 12 * 3600

/** The newest report per vocation, from what we had and a new poll's reports. */
export function latestTrainingReports(prev: readonly OfflineTrainingData[], fresh: readonly OfflineTrainingData[]): OfflineTrainingData[] {
  const byVoc = new Map<string, OfflineTrainingData>()
  for (const r of [...prev, ...fresh]) {
    const v = String(r.vocation).toLowerCase()
    const had = byVoc.get(v)
    if (!had || Date.parse(r.date) >= Date.parse(had.date)) byVoc.set(v, r)
  }
  return [...byVoc.values()]
}

/**
 * Seconds stored when the report was made. Draining reports give what's left. Filling ones are
 * read either way Observer may mean them: 6 h either way, and "1 h / 30 min to full" if small.
 */
export function storedAtReport(r: Pick<OfflineTrainingData, 'timeLeftSeconds' | 'poolIsGrowing'>): number {
  const left = Math.max(0, Math.min(TRAINING_POOL_MAX_S, r.timeLeftSeconds))
  if (!r.poolIsGrowing) return left
  return left < TRAINING_POOL_MAX_S / 2 ? TRAINING_POOL_MAX_S - left : left
}

export type TrainingEstimate = {
  /** Seconds stored now (estimated). */
  stored: number
  filling: boolean
  /** When the pool will be full (filling) or empty (draining), ms; null once it is. */
  doneAt: number | null
  /** The report it's based on (ms). */
  reportedAt: number
}

export function trainingEstimate(r: OfflineTrainingData, nowMs: number): TrainingEstimate {
  const reportedAt = Date.parse(r.date)
  const atReport = storedAtReport(r)
  // Emptied: training stopped, so it fills again from 0.
  const filling = r.poolIsGrowing || atReport === 0
  const elapsed = Math.max(0, (nowMs - reportedAt) / 1000)
  const stored = filling ? Math.min(TRAINING_POOL_MAX_S, atReport + elapsed) : Math.max(0, atReport - elapsed)
  const rest = filling ? TRAINING_POOL_MAX_S - stored : stored
  return { stored, filling, doneAt: rest > 0 ? nowMs + rest * 1000 : null, reportedAt }
}

/**
 * The report for a character: the newest one of its vocation, when it is the only character with a
 * training rule of that vocation (`tracked`: those characters' vocations, one entry per character).
 */
export function reportFor(
  reports: readonly OfflineTrainingData[],
  vocation: string,
  tracked: readonly string[],
): OfflineTrainingData | null {
  const v = vocation.toLowerCase()
  if (tracked.filter((x) => x.toLowerCase() === v).length !== 1) return null
  return reports.find((r) => String(r.vocation).toLowerCase() === v) ?? null
}
