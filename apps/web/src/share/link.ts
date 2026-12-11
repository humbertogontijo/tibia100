/**
 * Share links: one or more events (`event.ts`) in the URL fragment of `/s`, deflated. Fragments
 * never reach a server, so a link works with no server and no Nostr at all. It is every link the
 * site makes: a player's day on a world (Today's Network → Send), a character snapshot, a collection.
 *
 * Bundle: `{ v: 1, e: [[kind, created_at, tags, content, pubkey?, sig?], …] }` as JSON, deflated,
 * base64url. A signed event leaves out its `id`: it is the hash of the rest, worked out again when
 * the link is read (`readLink`), and the signature is checked against it.
 */
import { deflateSync, strFromU8, strToU8 } from 'fflate'
import { fromBase64Url, inflateCapped, toBase64Url } from '../lib/base64url'
import { appUrl } from '../lib/paths'
import { isEventShape, isSigned, type ShareEvent, type SignedEvent } from './event'

const VERSION = 1
export const SHARE_ROUTE = 's'

type Packed = [number, number, string[][], string] | [number, number, string[][], string, string, string]

/** The fragment (without `#`) that carries `events`. */
export function encodeBundle(events: ShareEvent[]): string {
  const e: Packed[] = events.map((x) =>
    isSigned(x) ? [x.kind, x.created_at, x.tags, x.content, x.pubkey, x.sig] : [x.kind, x.created_at, x.tags, x.content],
  )
  return toBase64Url(deflateSync(strToU8(JSON.stringify({ v: VERSION, e })), { level: 9 }))
}

/** The link that carries `events`. */
export const linkFor = (events: ShareEvent[]) => `${appUrl(SHARE_ROUTE)}#${encodeBundle(events)}`

/** The fragment in pasted text: a whole link, `#…`, or the bare code; whitespace (wrapped links) ignored. */
export function fragmentOf(text: string): string {
  const t = text.replace(/\s+/g, '')
  const hash = t.lastIndexOf('#')
  return hash >= 0 ? t.slice(hash + 1) : t
}

/**
 * The events a fragment carries, shape-checked; signatures NOT checked yet (`readLink` does).
 * Signed ones come back without `id` (see the file's comment). Null when it isn't a bundle.
 */
export function decodeBundle(fragment: string): ShareEvent[] | null {
  try {
    const raw = JSON.parse(strFromU8(inflateCapped(fromBase64Url(fragment.replace(/^#/, ''))))) as { v?: unknown; e?: unknown }
    if (raw?.v !== VERSION || !Array.isArray(raw.e)) return null
    const out: ShareEvent[] = []
    for (const p of raw.e as unknown[]) {
      if (!Array.isArray(p) || (p.length !== 4 && p.length !== 6)) continue
      const [kind, created_at, tags, content, pubkey, sig] = p as unknown[]
      const e = { kind, created_at, tags, content } as ShareEvent
      if (!isEventShape(e)) continue
      if (p.length === 6) {
        if (typeof pubkey !== 'string' || !/^[0-9a-f]{64}$/.test(pubkey) || typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig)) continue
        e.pubkey = pubkey
        e.sig = sig
      }
      out.push(e)
    }
    return out.length ? out : null
  } catch {
    return null
  }
}

/** An event read from a link: signed and checked, or unsigned (from a player without a key). */
export type LinkEvent = ShareEvent & { signed: boolean }

/**
 * The events a link carries, with every signature checked (and `id` worked out again). An event
 * whose signature doesn't hold is left out. Null when it isn't a link we can read.
 */
export async function readLink(fragment: string): Promise<LinkEvent[] | null> {
  const events = decodeBundle(fragment)
  if (!events) return null
  if (!events.some((e) => e.sig)) return events.map((e) => ({ ...e, signed: false }))
  const { getEventHash, verifyEvent } = await import('nostr-tools/pure')
  const out: LinkEvent[] = []
  for (const e of events) {
    if (!e.sig) {
      out.push({ ...e, signed: false })
      continue
    }
    const signed = { ...e, id: '' } as SignedEvent
    signed.id = getEventHash(signed)
    if (verifyEvent(signed)) out.push({ ...signed, signed: true })
  }
  return out.length ? out : null
}
