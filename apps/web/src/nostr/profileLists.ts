/**
 * The lists a key brought from elsewhere already has on Nostr: whom it follows (NIP-02, kind 3) and
 * whom it mutes publicly (NIP-51, kind 10000). They count here as followed and muted (`shared.ts`
 * `context`), without copying them into the site's own lists: what's followed or muted here wins,
 * and nothing is published. Read at most once a day (`shared.ts` `refreshProfileLists`); kept in this
 * browser only (`tibia100.nostrProfileLists`). No nostr-tools here, so Account reads it without the
 * Nostr bundle.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'tibia100.nostrProfileLists'

export type ProfileLists = { pubkey: string; at: number; follows: string[]; mutes: string[] }

const HEX64 = /^[0-9a-f]{64}$/
const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string' && HEX64.test(k)) : [])

function read(): ProfileLists | null {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<ProfileLists> | null
    return x && typeof x.pubkey === 'string' && typeof x.at === 'number' ? { pubkey: x.pubkey, at: x.at, follows: keys(x.follows), mutes: keys(x.mutes) } : null
  } catch {
    return null
  }
}

let current: ProfileLists | null = typeof localStorage === 'undefined' ? null : read()
const listeners = new Set<() => void>()

/** The lists read for `pubkey` (null when none were read for that key). */
export const profileLists = (pubkey?: string | null): ProfileLists | null => (current && (!pubkey || current.pubkey === pubkey) ? current : null)

export function setProfileLists(lists: ProfileLists | null): void {
  current = lists
  try {
    if (lists) localStorage.setItem(KEY, JSON.stringify(lists))
    else localStorage.removeItem(KEY)
  } catch {
    // Kept for this visit.
  }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

export function useProfileLists(): ProfileLists | null {
  return useSyncExternalStore(subscribe, () => current, () => null)
}

/**
 * Who counts as followed and muted: the site's lists, plus the profile's. The site's own choice wins
 * (followed here is never muted by the profile's list; muted here is never followed by it).
 */
export function effectiveLists(followed: string[], mutes: string[], lists: ProfileLists | null): { followed: Set<string>; mutes: Set<string> } {
  const f = new Set(followed)
  const m = new Set(mutes)
  for (const k of lists?.mutes ?? []) if (!f.has(k)) m.add(k)
  for (const k of lists?.follows ?? []) if (!m.has(k)) f.add(k)
  return { followed: f, mutes: m }
}
