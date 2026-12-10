/**
 * The raid alarm: a sound when Observer reports a raid on a character's world. Each character
 * picks its own: no raids, only ones that may bring something that character is still missing
 * (see `raidCandidates`), or every raid.
 *
 * One raid sounds once, however many times it is reported: Observer reports it again as it reveals
 * the area, then the subarea, then starts it (same `raidId`), several characters on its world may
 * want it, and several tabs may be open. So a raid is keyed by world and Observer's id, and `seen`
 * remembers when each key first qualified, across reloads and tabs.
 */
import type { WorldActivity } from '@tibia100/tibia-observer'
import type { Offer } from './observerLinks'

export type RaidAlarmMode = 'off' | 'missing' | 'all'
export const RAID_ALARM_MODES: RaidAlarmMode[] = ['off', 'missing', 'all']
/** A character that hasn't picked one. */
export const DEFAULT_RAID_ALARM: RaidAlarmMode = 'missing'

/** `name`: the TibiaWiki raid it is, once it started (see `raidOf`). */
export type RaidRow = { item: WorldActivity; offers: Offer[]; missing: number; name?: string }

/** One character's raid alarm: its world, its choice, and the raids on that world now. */
export type RaidWatch = { world: string; mode: RaidAlarmMode; raids: RaidRow[] }

/** When each raid (see `raidKey`) first qualified, in ms. */
export type RaidSeen = Record<string, number>

/** Forget raids older than this. */
const KEEP_MS = 24 * 3600_000

/** One raid, whoever reports it: its world and Observer's id. */
export const raidKey = (world: string, raidId: string) => `${world.trim().toLowerCase()}|${raidId}`

export function raidQualifies(row: RaidRow, mode: RaidAlarmMode): boolean {
  // An ended one is from earlier today (Observer keeps the day's raids): too late to sound.
  if (mode === 'off' || row.item.kind !== 'raid' || !row.item.raidId || row.item.ended) return false
  return mode === 'all' || row.missing > 0
}

/** The raids that should sound now, once each however many characters want them. */
export function qualifyingRaids(watches: RaidWatch[]): string[] {
  const keys = new Set<string>()
  for (const w of watches)
    for (const row of w.raids) if (raidQualifies(row, w.mode)) keys.add(raidKey(w.world, row.item.raidId!))
  return [...keys]
}

/**
 * `seen` with `keys` (raids that qualify now) added at `now` and old ones dropped, and the keys just
 * added (sound for those). `seen` comes back as the same object when nothing changed.
 */
export function markSeen(seen: RaidSeen, keys: string[], now: number): { seen: RaidSeen; fresh: string[] } {
  let next: RaidSeen | null = null
  const fresh: string[] = []
  for (const [key, at] of Object.entries(seen)) {
    if (now - at > KEEP_MS) {
      next ??= { ...seen }
      delete next[key]
    }
  }
  for (const key of keys) {
    if ((next ?? seen)[key] != null) continue
    next ??= { ...seen }
    next[key] = now
    fresh.push(key)
  }
  return { seen: next ?? seen, fresh }
}
