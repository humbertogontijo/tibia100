/**
 * Tibia Observer, through the Worker. Observer (observer.tibia.com) sends no CORS headers, so the
 * site sends its calls here and the Worker forwards them: only the endpoints the site knows
 * (OBSERVER_ENDPOINTS), only for the site's origins, keeping nothing about the user (the bearer
 * token passes through and is never stored or logged). It keeps nothing from the answers either:
 * players who choose to share their Observer's world facts do it themselves, on Nostr (the site's
 * `nostr/`, docs/nostr.md).
 */
import { OBSERVER_API_VERSION, OBSERVER_ENDPOINTS } from '@tibia100/tibia-observer'
import { json } from '../http'

const UPSTREAM = 'https://observer.tibia.com'
const PREFIX = `/api/v${OBSERVER_API_VERSION}`
const MAX_BODY = 64 * 1024
const USER_AGENT = 'Tibia100-observer-proxy/1.0'

export type ObserverEnv = { ALLOWED_ORIGINS?: string }

/** One matcher per known endpoint: method + path with `{param}` as one path segment. */
const ROUTES = Object.values(OBSERVER_ENDPOINTS).map((ep) => ({
  method: ep.method,
  pattern: new RegExp(`^${PREFIX}${ep.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\w+\\?\}/g, '[^/]+')}$`, 'i'),
}))

export function isAllowedRoute(method: string, pathname: string): boolean {
  return ROUTES.some((r) => r.method === method && r.pattern.test(pathname))
}

export function isAllowedOrigin(origin: string | null, env: ObserverEnv): boolean {
  if (!origin) return false
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true
  return (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean)
    .includes(origin)
}

function cors(origin: string): Record<string, string> {
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, accept',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
}

/** Whether `pathname` is Observer's proxied API. */
export const isObserverPath = (pathname: string) => pathname.toLowerCase().startsWith(`${PREFIX}/`.toLowerCase())

/** Forwards one Observer request. */
export async function handleObserver(request: Request, url: URL, env: ObserverEnv): Promise<Response> {
  const origin = request.headers.get('origin')
  if (!isAllowedOrigin(origin, env)) return json(403, { error: 'origin not allowed' })
  const headers = cors(origin!)

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (!isAllowedRoute(request.method, url.pathname)) return json(404, { error: 'unknown endpoint' }, headers)

  // Observer's Cloudflare challenges requests unless they carry a User-Agent *and* accept-encoding
  // (Workers send neither by default). The Worker runtime decompresses the answer for us.
  const forward = new Headers({ accept: 'application/json', 'accept-encoding': 'gzip', 'user-agent': USER_AGENT })
  const auth = request.headers.get('authorization')
  if (auth) forward.set('authorization', auth)
  let body: string | undefined
  if (request.method === 'POST') {
    body = await request.text()
    if (body.length > MAX_BODY) return json(413, { error: 'body too large' }, headers)
    forward.set('content-type', request.headers.get('content-type') ?? 'application/json')
  }

  let upstream: Response
  try {
    upstream = await fetch(`${UPSTREAM}${url.pathname}${url.search}`, { method: request.method, headers: forward, body })
  } catch {
    return json(502, { error: 'observer.tibia.com unreachable' }, headers)
  }
  const out = new Headers(headers)
  const type = upstream.headers.get('content-type')
  if (type) out.set('content-type', type)
  // Lets the site tell a Cloudflare challenge on Observer apart from a real API error.
  const challenge = upstream.headers.get('cf-mitigated')
  if (challenge) out.set('x-upstream-cf-mitigated', challenge)
  out.set('access-control-expose-headers', 'x-upstream-cf-mitigated')
  return new Response(upstream.body, { status: upstream.status, headers: out })
}
