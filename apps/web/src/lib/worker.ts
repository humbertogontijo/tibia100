/**
 * The Tibia100 Cloudflare Worker (apps/worker): the Observer proxy and world log, and server-save boot times.
 * `VITE_WORKER_URL` overrides it (e.g. `wrangler dev` at http://localhost:8787).
 */
export const WORKER_URL: string = import.meta.env.VITE_WORKER_URL ?? 'https://tibia100.tibia100-observer-proxy.workers.dev'
