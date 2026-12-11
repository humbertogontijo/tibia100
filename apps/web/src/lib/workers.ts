/**
 * Tibia100's Cloudflare Workers, as the site reaches them. Each has a `VITE_…` override (e.g.
 * `wrangler dev` at http://localhost:8787).
 */

/** The Observer proxy (apps/proxy). A player may point the site at their own copy instead (observer/proxy.ts). */
export const PROXY_URL: string = import.meta.env.VITE_PROXY_URL ?? 'https://proxy.tibia100.workers.dev'

/** Server-save boot times (apps/server-save, the store Worker). */
export const SERVER_SAVE_URL: string = import.meta.env.VITE_SERVER_SAVE_URL ?? 'https://server-save.tibia100.workers.dev'
