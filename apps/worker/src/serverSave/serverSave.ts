/**
 * Server-save boot times, served to the site. The shard Workers (apps/server-save) record them,
 * each its part of the cycle in KV (`cycle:<date>:<shard>`); this joins the parts on read.
 * Cycles from before sharding sit under `cycle:<date>` and are served as they are.
 */
import { SERVER_SAVE_SHARDS, currentDate, cycleKey, mergeCycles, type ServerSaveCycle } from '@tibia100/tibiadata'
import { json } from '../http'

export type ServerSaveEnv = { SERVER_SAVE: KVNamespace }

export async function readCycle(env: ServerSaveEnv, date: string): Promise<ServerSaveCycle | null> {
  const parts = await Promise.all(
    Array.from({ length: SERVER_SAVE_SHARDS }, (_, shard) => env.SERVER_SAVE.get<ServerSaveCycle>(cycleKey(date, shard), 'json')),
  )
  return mergeCycles(parts.filter((p) => p != null)) ?? env.SERVER_SAVE.get<ServerSaveCycle>(cycleKey(date), 'json')
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Public, read-only: any origin may read boot times. */
export async function serveServerSave(request: Request, url: URL, env: ServerSaveEnv): Promise<Response> {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' }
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
  return cycle ? json(200, cycle, headers) : json(404, { error: 'no cycle recorded' }, headers)
}
