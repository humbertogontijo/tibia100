/**
 * The notification history: what sounded (or would have, while paused), so a player who only heard
 * the bell can see what it was. One entry per raid (keyed like `raidKey`), stamped when it first
 * sounded; its details are refreshed as Observer reveals more (area, then subarea, then which raid
 * it is), so the entry names the raid even when the sound came at the first announcement.
 */

export type NotificationEntry = {
  /** The raid (see `raidKey`). */
  key: string
  kind: 'raid'
  /** When it sounded, in ms. */
  at: number
  world: string
  raidId: string
  /** The characters (ids) whose raid alarm wanted it. */
  characters: string[]
  area?: string
  subarea?: string
  /** The TibiaWiki raid it is, once it started. */
  name?: string
  /** When the raid starts (ISO). */
  start?: string
  /** It came up while raid alarms were paused: logged, but nothing sounded. */
  silent?: boolean
  read: boolean
}

/** What Observer says about a raid now, to refresh its entry with. */
export type EntryDetails = Pick<NotificationEntry, 'area' | 'subarea' | 'name' | 'start'>

/** Forget entries older than this, and keep at most `MAX`. */
const KEEP_MS = 3 * 24 * 3600_000
const MAX = 60

const DETAIL_FIELDS = ['area', 'subarea', 'name', 'start'] as const

/** `log` with `entries` added (newest first; a raid already logged keeps its entry) and old ones dropped. */
export function addEntries(log: NotificationEntry[], entries: NotificationEntry[], now: number): NotificationEntry[] {
  const known = new Set(log.map((e) => e.key))
  const added = entries.filter((e) => !known.has(e.key) && (known.add(e.key), true))
  return [...added, ...log]
    .filter((e) => now - e.at <= KEEP_MS)
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX)
}

/**
 * `log` with each entry's details updated from `details` (by key), keeping what's known when Observer
 * no longer says (an ended raid drops out of its reports). The same array when nothing changed.
 */
export function refreshEntries(log: NotificationEntry[], details: Map<string, EntryDetails>): NotificationEntry[] {
  let changed = false
  const next = log.map((e) => {
    const d = details.get(e.key)
    if (!d) return e
    const patch: EntryDetails = {}
    for (const f of DETAIL_FIELDS) if (d[f] && d[f] !== e[f]) patch[f] = d[f]
    if (!Object.keys(patch).length) return e
    changed = true
    return { ...e, ...patch }
  })
  return changed ? next : log
}

/** `log` with `keys` (every entry when omitted) marked read; the same array when nothing changed. */
export function markRead(log: NotificationEntry[], keys?: string[]): NotificationEntry[] {
  const want = keys && new Set(keys)
  if (!log.some((e) => !e.read && (!want || want.has(e.key)))) return log
  return log.map((e) => (!e.read && (!want || want.has(e.key)) ? { ...e, read: true } : e))
}

export const unreadCount = (log: NotificationEntry[]) => log.filter((e) => !e.read).length
