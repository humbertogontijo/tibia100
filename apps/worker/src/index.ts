/**
 * Tibia100's Cloudflare Worker: two parts that share nothing but this router.
 *
 *  - Observer (./observer): the proxy to observer.tibia.com and the world log kept from its answers
 *    (`/api/v1.0/...`), in the `tibia100-observer` D1 database.
 *  - Server save (./serverSave): boot times recorded by the cron around each server save and served
 *    at `/server-save/latest` and `/server-save/<YYYY-MM-DD>`, in the `SERVER_SAVE` KV namespace.
 */
import { json } from './http'
import { handleObserver, isObserverPath, observerDaily, type ObserverEnv } from './observer/proxy'
import { serveServerSave, tick, type ServerSaveEnv } from './serverSave/serverSave'

export type Env = ServerSaveEnv & ObserverEnv

export default {
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const log = (tag: string, job: Promise<string>) =>
      job.then(
        (msg) => console.log(`[${tag}] ${msg}`),
        (err: unknown) => console.error(`[${tag}] ${err instanceof Error ? err.message : String(err)}`),
      )
    const now = new Date()
    const jobs = [log('server-save', tick(env))]
    // Once a day, at the window's first tick.
    if (now.getUTCHours() === 7 && now.getUTCMinutes() === 0) jobs.push(log('world-log', observerDaily(env, now)))
    ctx.waitUntil(Promise.all(jobs))
  },

  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '/health') return json(200, { ok: true })
    if (url.pathname.startsWith('/server-save/')) return serveServerSave(request, url, env)
    if (isObserverPath(url.pathname)) return handleObserver(request, url, env, ctx)
    return json(404, { error: 'unknown path' })
  },
}
