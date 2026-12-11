/**
 * Character verification, NIP-39 style, checked by every reader (docs/nostr.md):
 *
 * 1. Claim: the player's identities event (kind 10011) lists `["i", "tibia:<name, lowercase>", <name>]`.
 * 2. Proof: the character's comment on tibia.com has the player's `npub` (NIP-39's proof text).
 *    Done once; it has to stay there, since each check reads the comment as it is now.
 * 3. Check: this browser reads the character from TibiaData and looks for the `npub`; a result is
 *    kept {@link OK_MS} (a failed one {@link FAIL_MS}), so a removed code or a sold character
 *    stops counting on its own.
 *
 * Nothing is stored anywhere but here.
 */
import { fetchCharacter } from '@tibia100/tibiadata'
import { KIND, tagValues, type ShareEvent, type SignedEvent } from '../share/event'
import { myPubkey, npub, publish, query, sign } from './client'
import { localSecret, nostrSettings } from './settings'

const CACHE_KEY = 'tibia100.nostrVerified'
const OK_MS = 24 * 3_600_000
const FAIL_MS = 3_600_000
const PLATFORM = 'tibia:'
/** Claims checked per author (the latest claimed, their main character, comes first), and TibiaData lookups at once. */
const CLAIMS_PER_AUTHOR = 2
const LOOKUPS_AT_ONCE = 4

export type VerifiedCharacter = { name: string; world: string }
type Cached = { ok: boolean; name: string; world: string; at: number }

function readCache(): Record<string, Cached> {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Record<string, Cached>
  } catch {
    return {}
  }
}
function writeCache(c: Record<string, Cached>) {
  const now = Date.now()
  const kept = Object.fromEntries(Object.entries(c).filter(([, v]) => now - v.at < (v.ok ? OK_MS : FAIL_MS)))
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(kept))
  } catch {
    // Not kept: checked again next time.
  }
}

const cacheKey = (pubkey: string, name: string) => `${pubkey}|${name.toLowerCase()}`

/** The character names an identities event claims. */
export const claimedNames = (e: ShareEvent) =>
  tagValues(e, 'i')
    .filter((v) => v.startsWith(PLATFORM))
    .map((v) => v.slice(PLATFORM.length))
    .filter(Boolean)

/** Whether `comment` proves `pubkey` (its npub, anywhere in it). */
export const proves = (comment: string, pubkey: string) => comment.toLowerCase().includes(npub(pubkey))

/** Checks one claim against TibiaData; the character as tibia.com writes it, or null. */
export async function checkClaim(pubkey: string, name: string, fresh = false): Promise<VerifiedCharacter | null> {
  const key = cacheKey(pubkey, name)
  const cache = readCache()
  const hit = cache[key]
  if (!fresh && hit && Date.now() - hit.at < (hit.ok ? OK_MS : FAIL_MS)) return hit.ok ? { name: hit.name, world: hit.world } : null
  let result: VerifiedCharacter | null = null
  try {
    const c = await fetchCharacter(name, (url) => fetch(url, { signal: AbortSignal.timeout(8_000) }))
    if (c && proves(c.comment, pubkey)) result = { name: c.name, world: c.world }
  } catch {
    // TibiaData can't be reached: say nothing, and don't remember it.
    return hit?.ok ? { name: hit.name, world: hit.world } : null
  }
  writeCache({ ...readCache(), [key]: { ok: !!result, name: result?.name ?? name, world: result?.world ?? '', at: Date.now() } })
  return result
}

/** What this browser already knows (cached checks), without asking anything. */
export function knownVerified(): Map<string, VerifiedCharacter[]> {
  const out = new Map<string, VerifiedCharacter[]>()
  const now = Date.now()
  for (const [k, v] of Object.entries(readCache())) {
    if (!v.ok || now - v.at >= OK_MS) continue
    const pk = k.slice(0, k.indexOf('|'))
    out.set(pk, [...(out.get(pk) ?? []), { name: v.name, world: v.world }])
  }
  return out
}

/** Reads the claims of `pubkeys` and checks each (cached); every author's verified characters. */
export async function verifyAuthors(pubkeys: string[]): Promise<Map<string, VerifiedCharacter[]>> {
  const unique = [...new Set(pubkeys)]
  if (!unique.length) return knownVerified()
  const claims = await query({ kinds: [KIND.identities], authors: unique }).catch(() => [] as SignedEvent[])
  const newest = new Map<string, SignedEvent>()
  for (const e of claims) if ((newest.get(e.pubkey)?.created_at ?? -1) < e.created_at) newest.set(e.pubkey, e)
  const out = new Map<string, VerifiedCharacter[]>()
  // A few claims per author, a few lookups at a time: a search with many new players mustn't flood TibiaData.
  const todo = [...newest.values()].flatMap((e) => claimedNames(e).slice(0, CLAIMS_PER_AUTHOR).map((name) => ({ pubkey: e.pubkey, name })))
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(LOOKUPS_AT_ONCE, todo.length) }, async () => {
      while (next < todo.length) {
        const { pubkey, name } = todo[next++]!
        const ok = await checkClaim(pubkey, name)
        if (ok) out.set(pubkey, [...(out.get(pubkey) ?? []), ok])
      }
    }),
  )
  return out
}

export type ClaimResult = { ok: true; character: VerifiedCharacter } | { ok: false; reason: 'noKey' | 'notFound' | 'noProof' | 'failed' }

/**
 * Verifies one of the player's characters: its comment must have their npub. Then publishes their
 * identities event with it (keeping any other identities they already listed), and, with a key made
 * here, a profile named after the character.
 */
export async function claimCharacter(name: string): Promise<ClaimResult> {
  const pk = await myPubkey()
  if (!pk) return { ok: false, reason: 'noKey' }
  let c
  try {
    c = await fetchCharacter(name.trim(), (url) => fetch(url, { signal: AbortSignal.timeout(8_000) }))
  } catch {
    return { ok: false, reason: 'failed' }
  }
  if (!c) return { ok: false, reason: 'notFound' }
  if (!proves(c.comment, pk)) return { ok: false, reason: 'noProof' }
  writeCache({ ...readCache(), [cacheKey(pk, c.name)]: { ok: true, name: c.name, world: c.world, at: Date.now() } })

  const [current] = (await query({ kinds: [KIND.identities], authors: [pk] }).catch(() => [])).sort((a, b) => b.created_at - a.created_at)
  const keep = (current?.tags ?? []).filter((t) => !(t[0] === 'i' && t[1]?.toLowerCase() === `${PLATFORM}${c.name.toLowerCase()}`))
  const now = Math.floor(Date.now() / 1000)
  const identities = await sign({ kind: KIND.identities, created_at: now, tags: [['i', `${PLATFORM}${c.name.toLowerCase()}`, c.name], ...keep], content: '' })
  if (!identities) return { ok: false, reason: 'noKey' }
  const out: SignedEvent[] = [identities]
  // A profile only for the key made here: a player's own Nostr profile is theirs to name.
  if (nostrSettings().signer === 'local' && localSecret()) {
    const profile = await sign({ kind: 0, created_at: now, tags: [], content: JSON.stringify({ name: c.name, about: `${c.name} (${c.world}) on Tibia100` }) })
    if (profile) out.push(profile)
  }
  await publish(out)
  return { ok: true, character: { name: c.name, world: c.world } }
}

/** The player's own verified characters, as this browser last checked them. */
export async function myCharacters(): Promise<VerifiedCharacter[]> {
  const pk = await myPubkey()
  return pk ? (knownVerified().get(pk) ?? []) : []
}
