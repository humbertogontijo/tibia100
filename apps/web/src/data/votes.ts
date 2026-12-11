/**
 * The player's own votes on others' shared days ("right" / "wrong", NIP-25 reactions sent by
 * `nostr/publishing.ts`), by the post's address (`kind:pubkey:d`): what the buttons show, and which
 * version of the post they voted on. Kept 30 days.
 */
import { useSyncExternalStore } from 'react'
import type { SharedRef } from '@tibia100/tibia-observer'

/** A shared post's address (`kind:pubkey:d`), what votes point at. */
export const addressOf = (r: SharedRef) => `${r.kind}:${r.pubkey}:${r.d}`

const KEY = 'tibia100.votes'
const KEEP_MS = 30 * 86_400_000

export type Vote = 'right' | 'wrong'
/** `on`: the version of the post voted on (a day post is sent again as it grows). */
type MyVote = { vote: Vote; at: number; on?: string }
type Stored = Record<string, MyVote>

const listeners = new Set<() => void>()
let cache: { raw: string | null; value: Stored } | null = null

function read(): Stored {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    return cache?.value ?? {}
  }
  if (cache && cache.raw === raw) return cache.value
  let value: Stored = {}
  try {
    value = raw ? (JSON.parse(raw) as Stored) : {}
  } catch {
    value = {}
  }
  cache = { raw, value }
  return value
}

export const myVote = (address: string): MyVote | undefined => read()[address]

/** Remembers (or, with null, forgets) the player's vote on a post. */
export function setMyVote(address: string, vote: MyVote | null): void {
  const now = Date.now()
  const next: Stored = {}
  for (const [k, v] of Object.entries(read())) if (now - v.at < KEEP_MS && k !== address) next[k] = v
  if (vote) next[address] = vote
  const raw = JSON.stringify(next)
  try {
    localStorage.setItem(KEY, raw)
  } catch {
    /* kept in memory for this page */
  }
  cache = { raw, value: next }
  listeners.forEach((fn) => fn())
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  const onStorage = (e: StorageEvent) => e.key === KEY && fn()
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

/** The player's vote on the post at `address`, if any. */
export function useMyVote(address: string): Vote | null {
  return useSyncExternalStore(subscribe, () => read()[address]?.vote ?? null, () => null)
}

/**
 * Whether the post changed since the player voted on it: their vote still counts (it points at the
 * post's address), but what they voted on isn't all that's there now.
 */
export function useChangedSinceVote(ref: SharedRef | undefined): boolean {
  const address = ref ? addressOf(ref) : ''
  const on = useSyncExternalStore(subscribe, () => (address ? (read()[address]?.on ?? '') : ''), () => '')
  return !!ref && !!on && on !== ref.id
}
