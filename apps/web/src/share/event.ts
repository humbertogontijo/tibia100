/**
 * What Tibia100 shares, in one shape: a Nostr event (NIP-01). A share link carries one or more of
 * them in its fragment (`link.ts`), and Nostr relays carry the same events (`../nostr`). So
 * everything that goes through Nostr can also go as a link, and a link signed by a player's key
 * says who sent it just like an event from a relay does.
 *
 * An event is unsigned (no `pubkey`, `id`, `sig`) when the player sharing it has no key: links work
 * without Nostr. Relays only ever get signed ones.
 *
 * Each kind of thing shared is a `ShareCodec` (`kinds/`): how a value becomes an event and how an
 * event, checked, becomes a value again. See docs/nostr.md for the kinds and their tags.
 */

/** An event as NIP-01 defines it; `pubkey`, `id` and `sig` only once signed. */
export type ShareEvent = {
  kind: number
  /** Unix seconds. */
  created_at: number
  tags: string[][]
  content: string
  pubkey?: string
  id?: string
  sig?: string
}

export type SignedEvent = ShareEvent & { pubkey: string; id: string; sig: string }

export const isSigned = (e: ShareEvent): e is SignedEvent => typeof e.pubkey === 'string' && typeof e.sig === 'string' && typeof e.id === 'string'

/**
 * The kinds we use. Ours are addressable (30000–39999: a newer event replaces the author's older
 * one with the same `d` tag); 36100–36107 were free in the NIPs list and nostr-protocol's
 * registry-of-kinds on 2026-12-10; 36100–36106 were used by earlier drafts and are free again. The
 * others are Nostr's own.
 */
export const KIND = {
  /** A character snapshot. Links only. */
  character: 36102,
  /** A collection. Links only. */
  collection: 36103,
  /** A player's day on a world: guide answers and Observer's facts, in one post (`kinds/day.ts`). */
  day: 36107,
  /** NIP-39: identities on other platforms (our `tibia:<name>` character claims, `nostr/verify.ts`). */
  identities: 10011,
  /** NIP-51 follow set: the players a key follows (`d` `tibia100-follows`, public: it ranks players). */
  followSet: 30000,
  /** NIP-09 deletion: a player takes back their day's post (`a` its address, `k` its kind). */
  deletion: 5,
  /** NIP-25 reaction: a vote on a player's shared day, `+` right, `-` wrong, `0` none (taken back). */
  reaction: 7,
  /** NIP-02 contact list: whom a key follows anywhere on Nostr (read only: they count as followed here). */
  contacts: 3,
  /** NIP-51 mute list (read only: public mutes count as muted here). */
  muteList: 10000,
  /** NIP-65 relay list: where a key reads and writes (published for keys made here). */
  relayList: 10002,
} as const

/** The first value of an event's first `name` tag. */
export function tagValue(e: ShareEvent, name: string): string | undefined {
  return e.tags.find((t) => t[0] === name)?.[1]
}

/** Every first value of an event's `name` tags. */
export function tagValues(e: ShareEvent, name: string): string[] {
  return e.tags.filter((t) => t[0] === name && typeof t[1] === 'string').map((t) => t[1]!)
}

/** How one kind of shared value becomes an event and back. */
export type ShareCodec<T> = {
  kind: number
  /** The (unsigned) event that carries `value`, made at `nowMs`. */
  toEvent(value: T, nowMs: number): ShareEvent
  /** What `event` carries, checked as of `nowMs`; null when it isn't a valid one of this kind. */
  fromEvent(event: ShareEvent, nowMs: number): T | null
}

/** Whether `e` is shaped like an event at all (links and relays are untrusted input). */
export function isEventShape(e: unknown): e is ShareEvent {
  if (!e || typeof e !== 'object') return false
  const x = e as Record<string, unknown>
  return (
    Number.isInteger(x.kind) &&
    Number.isInteger(x.created_at) &&
    typeof x.content === 'string' &&
    Array.isArray(x.tags) &&
    x.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === 'string'))
  )
}

export const seconds = (ms: number) => Math.floor(ms / 1000)
