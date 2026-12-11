/**
 * How each relay has been doing, as this browser saw it (Account → Network → Nostr → Relays): when
 * it last answered, when it last couldn't be reached, when it last took or turned down a post, and
 * whether it keeps expiring posts (NIP-40; posts only go to relays that do). Kept in this browser
 * only (`tibia100.relayHealth`), not in the account export. No nostr-tools here: the settings page
 * reads it without loading the Nostr bundle; `client.ts` writes it.
 */
import { useSyncExternalStore } from 'react'

const KEY = 'tibia100.relayHealth'

export type RelayHealth = {
  /** Last time it answered (a connection opened). */
  okAt?: number
  /** Last time it couldn't be reached. */
  failAt?: number
  /** Last time it took a post. */
  tookAt?: number
  /** Last time it turned a post down, and what it said. */
  refusedAt?: number
  refused?: string
  /** False when its NIP-11 document doesn't list NIP-40, so posts don't go to it. */
  expiry?: boolean
}

type All = Record<string, RelayHealth>

const norm = (url: string) => url.replace(/\/+$/, '')

function read(): All {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as All) : {}
  } catch {
    return {}
  }
}

let current: All = typeof localStorage === 'undefined' ? {} : read()
const listeners = new Set<() => void>()

/** Records something about a relay. */
export function noteRelay(url: string, patch: RelayHealth): void {
  const k = norm(url)
  current = { ...current, [k]: { ...current[k], ...patch } }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // Kept in memory for this visit.
  }
  for (const l of listeners) l()
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))

/** How a relay has been doing; `{}` before it was ever used here. */
export function useRelayHealth(url: string): RelayHealth {
  return useSyncExternalStore(subscribe, () => current[norm(url)] ?? NONE, () => NONE)
}
const NONE: RelayHealth = {}

export type RelayState = 'unused' | 'ok' | 'down' | 'noExpiry'

/** One word for a relay: never used here, answering, unreachable (last try failed), or skipped for posts. */
export function relayState(h: RelayHealth): RelayState {
  if ((h.failAt ?? 0) > (h.okAt ?? 0)) return 'down'
  if (h.expiry === false) return 'noExpiry'
  return h.okAt ? 'ok' : 'unused'
}
