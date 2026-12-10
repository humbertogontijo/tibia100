/**
 * Bytes ↔ base64url (RFC 4648 §5, no padding): how share links, collection links and browser
 * transfers carry binary payloads in a URL fragment or a pasted code. Also the inflate those
 * payloads go through, with a cap: a link is untrusted input, and a few KB of deflate can claim
 * gigabytes.
 */
import { Inflate } from 'fflate'

export function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Base64url or plain base64, with or without padding; whitespace (wrapped links) is ignored. */
export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')
  const bin = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The most a link payload may inflate to. A full character is well under 1 MB. */
const MAX_INFLATED = 8 * 1024 * 1024
/** Input fed per step: deflate expands at most ~1032×, so one step stays around 1 MB. */
const STEP = 1024

/** `inflateSync` that throws once the output passes `max` bytes, without producing the rest. */
export function inflateCapped(data: Uint8Array, max = MAX_INFLATED): Uint8Array {
  const chunks: Uint8Array[] = []
  let size = 0
  const inflate = new Inflate((chunk) => {
    size += chunk.length
    if (size > max) throw new Error(`inflates past ${max} bytes`)
    chunks.push(chunk)
  })
  for (let i = 0; i < data.length; i += STEP) inflate.push(data.subarray(i, i + STEP), i + STEP >= data.length)
  if (!data.length) inflate.push(data, true)
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}
