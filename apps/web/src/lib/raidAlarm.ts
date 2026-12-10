/**
 * The raid alarm: a sound when Observer reports a raid on the checker's world, either any raid or
 * only one that may bring something the character is still missing (see `raidCandidates`).
 *
 * Observer only says what is active now, so the alarm sounds once per raid, the first time we see
 * it qualify (a raid whose subarea reveals a missing boss qualifies only then). `seen` remembers
 * that time per raid across reloads, so opening another page doesn't sound it again.
 */
import type { WorldActivity } from '@tibia100/tibia-observer'
import type { Offer } from './observerLinks'

export type RaidAlarmMode = 'off' | 'missing' | 'all'
export const RAID_ALARM_MODES: RaidAlarmMode[] = ['off', 'missing', 'all']

/** `name`: the TibiaWiki raid it is, once it started (see `raidOf`). */
export type RaidRow = { item: WorldActivity; offers: Offer[]; missing: number; name?: string }

/** When each raid (Observer's id) first qualified, in ms. */
export type RaidSeen = Record<string, number>

/** Forget raids older than this. */
const KEEP_MS = 24 * 3600_000

export function raidQualifies(row: RaidRow, mode: RaidAlarmMode): boolean {
  // An ended one is from earlier today (Observer keeps the day's raids): too late to sound.
  if (mode === 'off' || row.item.kind !== 'raid' || !row.item.raidId || row.item.ended) return false
  return mode === 'all' || row.missing > 0
}

/**
 * `seen` with the raids that qualify now added (at `now`) and old ones dropped, and the ids just
 * added (sound for those). `seen` comes back as the same object when nothing changed.
 */
export function markSeen(seen: RaidSeen, rows: RaidRow[], mode: RaidAlarmMode, now: number): { seen: RaidSeen; fresh: string[] } {
  let next: RaidSeen | null = null
  const fresh: string[] = []
  for (const [id, at] of Object.entries(seen)) {
    if (now - at > KEEP_MS) {
      next ??= { ...seen }
      delete next[id]
    }
  }
  for (const row of rows) {
    const id = row.item.raidId
    if (!id || !raidQualifies(row, mode) || (next ?? seen)[id] != null) continue
    next ??= { ...seen }
    next[id] = now
    fresh.push(id)
  }
  return { seen: next ?? seen, fresh }
}
