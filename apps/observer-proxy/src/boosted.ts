/**
 * Boosted creature and boss history, recorded by the Worker's cron after each server save and
 * served to the site at `/boosted/history`.
 *
 * KV keeps the whole history in one key (`boosted:history`, newest last). A day is a few dozen
 * bytes, so years fit well under KV's value limit and the site reads it in one request.
 */
import { berlinDate, serverSaveAt } from '@tibia100/server-save'
import type { ServerSaveEnv } from './serverSave'

const MIN = 60_000
/** TibiaData refreshes its boosted lists a little after server save; don't ask before this. */
export const RECORD_AFTER_MS = 15 * MIN
/** Until this, a reading equal to yesterday's is treated as TibiaData not updated yet. */
export const SAME_AS_YESTERDAY_UNTIL_MS = 80 * MIN
export const HISTORY_KEY = 'boosted:history'

export type BoostedDay = { date: string; creature: string | null; boss: string | null }
export type Boosted = Omit<BoostedDay, 'date'>

export async function readHistory(env: ServerSaveEnv): Promise<BoostedDay[]> {
  return (await env.SERVER_SAVE.get<BoostedDay[]>(HISTORY_KEY, 'json')) ?? []
}

export async function fetchBoosted(): Promise<Boosted> {
  const get = async (url: string) => {
    const res = await fetch(url, {
      headers: { accept: 'application/json', 'user-agent': 'Tibia100 boosted recorder' },
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
    return (await res.json()) as Record<string, { boosted?: { name?: unknown } } | undefined>
  }
  const [creatures, bosses] = await Promise.all([
    get('https://api.tibiadata.com/v4/creatures'),
    get('https://api.tibiadata.com/v4/boostablebosses'),
  ])
  const name = (v: unknown) => (typeof v === 'string' && v ? v : null)
  return { creature: name(creatures.creatures?.boosted?.name), boss: name(bosses.boostable_bosses?.boosted?.name) }
}

/** One cron tick: record today's boosted pair once TibiaData shows it. */
export async function recordBoosted(env: ServerSaveEnv, now = new Date(), fetcher = fetchBoosted): Promise<string> {
  const date = berlinDate(now)
  const sinceSave = now.getTime() - serverSaveAt(date).getTime()
  if (sinceSave < RECORD_AFTER_MS) return 'too early'
  const history = await readHistory(env)
  if (history.some((d) => d.date === date)) return `${date} recorded`
  const today = await fetcher()
  if (!today.creature && !today.boss) return `${date} nothing boosted yet`
  const last = history.at(-1)
  const stale = last && last.creature === today.creature && last.boss === today.boss
  if (stale && sinceSave < SAME_AS_YESTERDAY_UNTIL_MS) return `${date} unchanged since ${last.date}, retrying`
  history.push({ date, ...today })
  history.sort((a, b) => a.date.localeCompare(b.date))
  await env.SERVER_SAVE.put(HISTORY_KEY, JSON.stringify(history))
  return `${date}: ${today.creature ?? '-'} / ${today.boss ?? '-'}`
}
