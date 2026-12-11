/**
 * The network's settings (Account → Network, docs/nostr.md), kept with the account settings so the
 * account export carries them. Both ways are off by default: nothing is sent, and relays are only
 * asked when the player opens Today's Network → Receive. The Nostr code (`client.ts`, a separate
 * bundle) loads only then, or once a key is in use.
 *
 * - `autoPull`: show what other players share as it comes (live, never kept here). Off (the
 *   default), the player adds it by hand from Today's Network → Receive (`data/imported.ts`).
 * - `share`: share automatically: the player's day on each of their worlds (guide answers they
 *   input, and their Observer's facts) goes out as it grows. Off, only by hand (Network → Send).
 * - `relays`: where to read and publish (public relays that keep NIP-40 expiration).
 * - `signer`: the key, made here or brought as an `nsec` (`tibia100.nostrKey`, hex), a NIP-07 browser
 *   extension, or a NIP-46 remote signer (`tibia100.nostrBunker`: the bunker and this browser's
 *   session key with it). `madeHere`: the site made the key, so the site also publishes its NIP-65
 *   relay list; a key brought from elsewhere keeps the lists it has (they're read instead).
 * - `followed`, `mutes`: public keys (hex); followed players' shares come first, muted ones' never
 *   count.
 */
import { useSyncExternalStore } from 'react'

export const NOSTR_SETTINGS_KEY = 'tibia100.nostr'
export const NOSTR_KEY = 'tibia100.nostrKey'
export const NOSTR_BUNKER = 'tibia100.nostrBunker'

/** Public relays that took our kinds, answered `#d`/`#w` filters and list NIP-40 (checked 2026-12-10). */
export const DEFAULT_RELAYS = ['wss://nos.lol', 'wss://relay.primal.net', 'wss://offchain.pub', 'wss://nostr.mom']

export type NostrSettings = {
  autoPull: boolean
  share: boolean
  relays: string[]
  signer: 'local' | 'nip07' | 'nip46' | null
  madeHere: boolean
  followed: string[]
  mutes: string[]
}

export const DEFAULT_SETTINGS: NostrSettings = {
  autoPull: false,
  share: false,
  relays: DEFAULT_RELAYS,
  signer: null,
  madeHere: false,
  followed: [],
  mutes: [],
}

const HEX64 = /^[0-9a-f]{64}$/
const keys = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === 'string' && HEX64.test(k)))] : [])
export const isRelayUrl = (u: string) => /^wss?:\/\/[^\s/]+[^\s]*$/.test(u)

function parse(raw: string | null): NostrSettings {
  if (!raw) return DEFAULT_SETTINGS
  try {
    const x = JSON.parse(raw) as Partial<NostrSettings>
    const relays = Array.isArray(x.relays) ? x.relays.filter((r): r is string => typeof r === 'string' && isRelayUrl(r)) : []
    return {
      autoPull: x.autoPull === true,
      share: x.share === true,
      relays: relays.length ? relays : DEFAULT_RELAYS,
      signer: x.signer === 'local' || x.signer === 'nip07' || x.signer === 'nip46' ? x.signer : null,
      madeHere: x.madeHere === true,
      followed: keys(x.followed),
      mutes: keys(x.mutes),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

function readRaw(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

let current = parse(readRaw(NOSTR_SETTINGS_KEY))
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())

function subscribe(fn: () => void) {
  listeners.add(fn)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== NOSTR_SETTINGS_KEY && e.key !== NOSTR_KEY && e.key !== NOSTR_BUNKER) return
    current = { ...parse(readRaw(NOSTR_SETTINGS_KEY)) }
    fn()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    window.removeEventListener('storage', onStorage)
  }
}

export const nostrSettings = (): NostrSettings => current

/** Changes the settings (merged into what's stored now). */
export function setNostrSettings(change: Partial<NostrSettings> | ((s: NostrSettings) => Partial<NostrSettings>)): void {
  const next = { ...current, ...(typeof change === 'function' ? change(current) : change) }
  current = next
  try {
    localStorage.setItem(NOSTR_SETTINGS_KEY, JSON.stringify(next))
  } catch {
    // Not saved: it applies until the page reloads.
  }
  emit()
}

export function useNostrSettings(): NostrSettings {
  return useSyncExternalStore(subscribe, () => current, () => DEFAULT_SETTINGS)
}

// ---- the key made here

/** The secret key made here (hex), when the player chose one. */
export function localSecret(): string | null {
  const v = readRaw(NOSTR_KEY)
  return v && HEX64.test(v) ? v : null
}

export function setLocalSecret(hex: string | null): void {
  try {
    if (hex) localStorage.setItem(NOSTR_KEY, hex)
    else localStorage.removeItem(NOSTR_KEY)
  } catch {
    // Not saved.
  }
  // A new object, so `useNostrSettings` readers render again.
  current = { ...current }
  emit()
}

// ---- the remote signer (NIP-46)

/** A remote signer: its `bunker://` address, this browser's session key with it (hex), and the player's public key. */
export type BunkerSession = { url: string; client: string; pubkey: string }

export function bunkerSession(): BunkerSession | null {
  try {
    const x = JSON.parse(readRaw(NOSTR_BUNKER) ?? 'null') as Partial<BunkerSession> | null
    return x && typeof x.url === 'string' && typeof x.client === 'string' && HEX64.test(x.client) && typeof x.pubkey === 'string' && HEX64.test(x.pubkey)
      ? { url: x.url, client: x.client, pubkey: x.pubkey }
      : null
  } catch {
    return null
  }
}

export function setBunkerSession(b: BunkerSession | null): void {
  try {
    if (b) localStorage.setItem(NOSTR_BUNKER, JSON.stringify(b))
    else localStorage.removeItem(NOSTR_BUNKER)
  } catch {
    // Not saved.
  }
  current = { ...current }
  emit()
}

/** Follows `pubkey` (their shares come first) or unfollows; following unmutes. */
export function setFollowed(pubkey: string, on: boolean): void {
  setNostrSettings((s) => ({
    followed: on ? [...new Set([...s.followed, pubkey])] : s.followed.filter((k) => k !== pubkey),
    mutes: on ? s.mutes.filter((k) => k !== pubkey) : s.mutes,
  }))
}

/** Mutes `pubkey` (nothing of theirs counts) or unmutes; muting unfollows. */
export function setMuted(pubkey: string, on: boolean): void {
  setNostrSettings((s) => ({
    mutes: on ? [...new Set([...s.mutes, pubkey])] : s.mutes.filter((k) => k !== pubkey),
    followed: on ? s.followed.filter((k) => k !== pubkey) : s.followed,
  }))
}

/** A key shown without the Nostr bundle: its first and last hex digits. */
export const shortKey = (pubkey: string) => `${pubkey.slice(0, 6)}…${pubkey.slice(-4)}`
