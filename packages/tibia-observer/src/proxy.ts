/**
 * What an Observer proxy (apps/proxy) says about itself at `/version`, shared by the Worker that
 * answers and the site that reads it.
 */

/** Where the proxy's code is. A fork's own deploy keeps pointing at the code it came from. */
export const OBSERVER_REPOSITORY = 'https://github.com/humbertogontijo/tibia100'

/** How a proxy names itself: the site only talks to an address that answers with this. */
export const PROXY_SERVICE = 'tibia100-observer-proxy' as const

export type ProxyVersion = {
  service: typeof PROXY_SERVICE
  /** The commit the Worker was built from; null when it wasn't deployed by the public workflow. */
  commit: string | null
  /** The proxy's code at that commit (or at `main` when it names none). */
  source: string
  /** The GitHub Actions run that deployed it. */
  deploy: string | null
}

const link = (v: unknown, base: string) => (typeof v === 'string' && v.startsWith(`${base}/`) ? v : null)

/** A `/version` answer, or null when it isn't one. Links must stay inside `repository`. */
export function parseProxyVersion(body: unknown, repository: string = OBSERVER_REPOSITORY): ProxyVersion | null {
  if (!body || typeof body !== 'object') return null
  const v = body as Record<string, unknown>
  if (v.service !== PROXY_SERVICE) return null
  const commit = typeof v.commit === 'string' && /^[0-9a-f]{40}$/.test(v.commit) ? v.commit : null
  return {
    service: PROXY_SERVICE,
    commit,
    source: link(v.source, repository) ?? `${repository}/tree/main/apps/proxy`,
    deploy: commit ? link(v.deploy, repository) : null,
  }
}
