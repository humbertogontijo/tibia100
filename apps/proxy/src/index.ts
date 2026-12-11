/**
 * Tibia100's Observer proxy: the whole Worker is this router and ./proxy.
 *
 *  - `/api/v1.0/...`: forwarded to observer.tibia.com (./proxy). Nothing is kept or logged.
 *  - `/version`: the commit this Worker was built from and the GitHub Actions run that deployed
 *    it, so anyone can read the exact code and its deploy log.
 */
import { OBSERVER_REPOSITORY, PROXY_SERVICE, type ProxyVersion } from '@tibia100/tibia-observer'
import { json } from './http'
import { handleObserver, isObserverPath, type ObserverEnv } from './proxy'

export type Env = ObserverEnv & {
  RATE_LIMITER?: RateLimit
  /** Set by the deploy workflow; missing on a deploy made by hand. */
  COMMIT?: string
  DEPLOY_RUN?: string
}

/** What `/version` answers. `commit` is null when the deploy didn't come from the workflow. */
export function version(env: Env): ProxyVersion {
  const commit = /^[0-9a-f]{40}$/.test(env.COMMIT ?? '') ? env.COMMIT! : null
  const run = /^\d+$/.test(env.DEPLOY_RUN ?? '') ? env.DEPLOY_RUN! : null
  return {
    service: PROXY_SERVICE,
    commit,
    source: `${OBSERVER_REPOSITORY}/tree/${commit ?? 'main'}/apps/proxy`,
    deploy: commit && run ? `${OBSERVER_REPOSITORY}/actions/runs/${run}` : null,
  }
}

/**
 * Whether `request`'s client is over its rate (per IP; see `ratelimits` in wrangler.jsonc). The
 * proxy's origin check is CORS, not access control (any script can send an Origin header), so
 * this is what keeps a script from hammering Observer through the Worker.
 */
async function overRate(request: Request, env: Env): Promise<boolean> {
  if (!env.RATE_LIMITER) return false
  const ip = request.headers.get('cf-connecting-ip')
  if (!ip) return false
  try {
    return !(await env.RATE_LIMITER.limit({ key: ip })).success
  } catch {
    // A broken limiter lets the request through. Nothing is logged: this Worker keeps no logs.
    return false
  }
}

const OPEN = { 'access-control-allow-origin': '*' }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true })
    if (url.pathname === '/version') return json(200, version(env), { ...OPEN, 'cache-control': 'no-store' })
    if (await overRate(request, env)) return json(429, { error: 'too many requests' }, { ...OPEN, 'retry-after': '60' })
    if (isObserverPath(url.pathname)) return handleObserver(request, url, env)
    return json(404, { error: 'unknown path' })
  },
}
