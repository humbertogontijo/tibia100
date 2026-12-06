/**
 * The tibia100 Cloudflare Worker (apps/observer-proxy): Observer proxy and server-save boot times.
 * `VITE_WORKER_URL` overrides it (e.g. `wrangler dev` at http://localhost:8787).
 */
export const WORKER_URL: string = import.meta.env.VITE_WORKER_URL ?? 'https://tibia100-observer.tibia100-observer-proxy.workers.dev'
