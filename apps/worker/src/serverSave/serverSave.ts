/**
 * Server-save boot times, served to the site. The shard Workers (apps/server-save) record them in
 * the ServerSaveStore Durable Object (./store). Cycles from before it sit in KV (`cycle:<date>`)
 * and are served from there.
 */
import { SERVER_SAVE_STORE, currentDate, type ServerSaveCycle } from '@tibia100/tibiadata'
import { json } from '../http'
import type { ServerSaveStore } from './store'

export type ServerSaveEnv = { SERVER_SAVE: KVNamespace; SERVER_SAVE_STORE: DurableObjectNamespace<ServerSaveStore> }

export async function readCycle(env: ServerSaveEnv, date: string): Promise<ServerSaveCycle | null> {
  const store = env.SERVER_SAVE_STORE.get(env.SERVER_SAVE_STORE.idFromName(SERVER_SAVE_STORE))
  return ((await store.cycle(date)) as ServerSaveCycle | null) ?? env.SERVER_SAVE.get<ServerSaveCycle>(`cycle:${date}`, 'json')
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Public, read-only: any origin may read boot times. */
export async function serveServerSave(request: Request, url: URL, env: ServerSaveEnv): Promise<Response> {
  const headers: Record<string, string> = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60' }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...headers, 'access-control-allow-methods': 'GET' } })
  if (request.method !== 'GET') return json(405, { error: 'GET only' }, headers)
  const name = url.pathname.slice('/server-save/'.length)
  let date: string
  if (name === 'latest') date = currentDate(new Date())
  else if (DATE.test(name)) date = name
  else return json(404, { error: 'unknown path' }, headers)
  let cycle = await readCycle(env, date)
  // Before today's first tick wrote anything, `latest` is still yesterday's cycle.
  if (!cycle && name === 'latest') cycle = await readCycle(env, new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10))
  if (!cycle) return json(404, { error: 'no cycle recorded' }, headers)
  // While a cycle is open boots land every minute: no cache anywhere between here and the site.
  if (!cycle.complete) headers['cache-control'] = 'no-store'
  return json(200, cycle, headers)
}
