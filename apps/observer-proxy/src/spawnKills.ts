/**
 * The day each world last killed each world-spawning creature (bosses and rare creatures), kept current by the Worker's cron after
 * tibiamaps/tibia-kill-stats publishes a new day (around 04:00 Berlin), and served to the site at
 * `/spawns/kills/<World>`. The site bakes in the same dates as of its build (`spawn-chances.json`)
 * and takes whichever is newer, so this only has to carry the days since.
 *
 * KV keeps everything in one key (`spawns:kills`): ~100 worlds × ~80 creatures × a date.
 * A day is recorded a batch of worlds per tick, to stay well under the Worker's subrequest limit.
 */
import { berlinDate, parseWorldsResponse, TIBIADATA_WORLDS_URL } from '@tibia100/tibiadata'
import bossNames from '@tibia100/data/kill-stats/boss-names'
import type { ServerSaveEnv } from './serverSave'

const RAW = 'https://raw.githubusercontent.com/tibiamaps/tibia-kill-stats/main/data'
export const KILLS_KEY = 'spawns:kills'
/** The key before the rename: read until the first write under the new one. */
export const LEGACY_KILLS_KEY = 'bosses:kills'
/** Worlds read per cron tick. */
export const BATCH = 25
const DAY = 86_400_000

export type SpawnKills = {
  /** Last kill-statistics day recorded for every world (null before the first). */
  date: string | null
  /** First day of the unbroken run of recorded days ending at `date`: kills since then are all here. */
  from: string | null
  /** A day being recorded and the worlds done so far (the batches of one day). */
  pending: { date: string; worlds: string[]; done: string[] } | null
  /** World → boss name → last day it was killed (as the kill statistics name days). */
  worlds: Record<string, Record<string, string>>
}

const EMPTY: SpawnKills = { date: null, from: null, pending: null, worlds: {} }
const tracked = new Set(bossNames as string[])

export async function readKills(env: ServerSaveEnv): Promise<SpawnKills> {
  return (
    (await env.SERVER_SAVE.get<SpawnKills>(KILLS_KEY, 'json')) ??
    (await env.SERVER_SAVE.get<SpawnKills>(LEGACY_KILLS_KEY, 'json')) ??
    EMPTY
  )
}

export type Fetcher = (url: string) => Promise<Response>
const defaultFetch: Fetcher = (url) =>
  fetch(url, { headers: { 'user-agent': 'Tibia100 spawn kill recorder' }, signal: AbortSignal.timeout(20_000) })

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + DAY).toISOString().slice(0, 10)

/** One cron tick: record a batch of worlds of the newest kill-statistics day. */
export async function recordSpawnKills(env: ServerSaveEnv, now = new Date(), get: Fetcher = defaultFetch): Promise<string> {
  const state = await readKills(env)
  if (state.date === berlinDate(now) && !state.pending) return `${state.date} recorded`

  let pending = state.pending
  if (!pending) {
    // The newest day: every world's folder names it in latest.json.
    const res = await get(`${RAW}/antica/latest.json`)
    if (!res.ok) throw new Error(`latest.json HTTP ${res.status}`)
    const date = (await res.text()).trim().replace(/\.json$/, '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`latest.json: ${date}`)
    if (state.date && date <= state.date) return `${date} not newer than ${state.date}`
    const list = await get(TIBIADATA_WORLDS_URL)
    if (!list.ok) throw new Error(`TibiaData worlds HTTP ${list.status}`)
    const worlds = parseWorldsResponse(await list.json()).worlds.map((w) => w.name)
    if (!worlds.length) throw new Error('TibiaData listed no worlds')
    pending = { date, worlds: worlds.sort(), done: [] }
  }

  const batch = pending.worlds.filter((w) => !pending!.done.includes(w)).slice(0, BATCH)
  let killed = 0
  for (const world of batch) {
    const res = await get(`${RAW}/_yesterday/${encodeURIComponent(world)}.json`)
    // A world the kill statistics don't have (new, merged away): nothing to record.
    if (res.status === 404) {
      pending.done.push(world)
      continue
    }
    if (!res.ok) throw new Error(`${world}: HTTP ${res.status}`)
    const day = (await res.json()) as Record<string, number>
    for (const [race, n] of Object.entries(day)) {
      if (n > 0 && tracked.has(race)) {
        ;(state.worlds[world] ??= {})[race] = pending.date
        killed++
      }
    }
    pending.done.push(world)
  }

  const finished = pending.done.length >= pending.worlds.length
  const next: SpawnKills = finished
    ? { date: pending.date, from: state.date && nextDay(state.date) === pending.date ? state.from : pending.date, pending: null, worlds: state.worlds }
    : { ...state, pending }
  await env.SERVER_SAVE.put(KILLS_KEY, JSON.stringify(next))
  return `${pending.date}: ${pending.done.length}/${pending.worlds.length} worlds, ${killed} boss kills${finished ? ', done' : ''}`
}

/** What the site reads for one world. */
export function worldKills(state: SpawnKills, world: string) {
  return { date: state.date, from: state.from, kills: state.worlds[world] ?? {} }
}
