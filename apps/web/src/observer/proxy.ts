/**
 * Which Observer proxy the site calls, and what that proxy says it runs. Observer accepts no calls
 * from websites, so every one goes through a proxy (apps/proxy): Tibia100's, or a copy of it the
 * player deployed and entered here. A proxy sees the session token, so an address is only taken
 * from what the player types, never from a link.
 */
import { parseProxyVersion, type ProxyVersion } from '@tibia100/tibia-observer'

/** A typed proxy address as its origin, or null: https only (http for this machine, for `wrangler dev`). */
export function normalizeProxyUrl(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) return null
  if (url.username || url.password) return null
  return url.origin
}

/** What the proxy at `base` says it runs; null when it doesn't answer as an Observer proxy. */
export async function fetchProxyVersion(base: string, fetchImpl: typeof fetch = fetch): Promise<ProxyVersion | null> {
  const res = await fetchImpl(`${base}/version`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) })
  if (!res.ok) return null
  return parseProxyVersion(await res.json().catch(() => null))
}
