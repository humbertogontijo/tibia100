/**
 * The server-save store Worker: holds the boot times the watchers (../watch) record, in the
 * ServerSaveStore Durable Object (./store), and serves them (./serve) at `/latest` and
 * `/<YYYY-MM-DD>`.
 */
import { json } from '../http'
import { serveServerSave, type ServerSaveEnv } from './serve'

export { ServerSaveStore } from './store'

export type Env = ServerSaveEnv & { RATE_LIMITER?: RateLimit }

/** Whether `request`'s client is over its rate (per IP; see `ratelimits` in wrangler.store.jsonc). */
async function overRate(request: Request, env: Env): Promise<boolean> {
  if (!env.RATE_LIMITER) return false
  const ip = request.headers.get('cf-connecting-ip')
  if (!ip) return false
  try {
    return !(await env.RATE_LIMITER.limit({ key: ip })).success
  } catch (err) {
    // Let the request through, but say so: a broken limiter must show in the logs.
    console.error(`[rate-limit] ${err instanceof Error ? err.message : String(err)}`)
    return false
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true })
    if (await overRate(request, env))
      return json(429, { error: 'too many requests' }, { 'access-control-allow-origin': '*', 'retry-after': '60' })
    return serveServerSave(request, url, env)
  },
}
