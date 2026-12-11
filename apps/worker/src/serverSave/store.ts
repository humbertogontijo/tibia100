/**
 * The one Durable Object that holds the server-save cycles (named SERVER_SAVE_STORE). The shard
 * Workers (apps/server-save) fetch from TibiaData and call it to fold what they read in; it runs
 * one call at a time, so both shards update one cycle without losing each other's writes, and a
 * read sees the latest write at once (KV could lag up to a minute between locations).
 */
import { DurableObject } from 'cloudflare:workers'
import { finishTick, planTick, watchDate, type ServerSaveCycle, type TickPlan, type WorldDetail, type WorldSnapshot } from '@tibia100/tibiadata'

const HISTORY_DAYS = 90
const key = (date: string) => `cycle:${date}`

export class ServerSaveStore extends DurableObject {
  /** Step 1 of a shard's tick: fold its share of the world list in; returns the pages to read. */
  async foldList(shard: number, snap: WorldSnapshot, nowIso: string, budget: number): Promise<TickPlan> {
    const now = new Date(nowIso)
    const today = watchDate(now)
    if (!today) return { done: 'outside window' }
    const prior = (await this.ctx.storage.get<ServerSaveCycle>(key(today))) ?? null
    const { cycle, plan } = planTick(prior, shard, snap, now, budget)
    if (cycle) {
      if (!prior) await this.prune(today)
      await this.ctx.storage.put(key(today), cycle)
    }
    return plan
  }

  /** Step 2: fold the pages read in. Returns a line for the shard's log. */
  async foldPages(date: string, pages: WorldDetail[], nowIso: string): Promise<string> {
    const cycle = await this.ctx.storage.get<ServerSaveCycle>(key(date))
    if (!cycle) return `${date}: no cycle`
    const line = finishTick(cycle, pages, new Date(nowIso))
    await this.ctx.storage.put(key(date), cycle)
    return `${date}: ${line}`
  }

  async cycle(date: string): Promise<ServerSaveCycle | null> {
    return (await this.ctx.storage.get<ServerSaveCycle>(key(date))) ?? null
  }

  /** Drop cycles older than HISTORY_DAYS (run when a day's cycle starts). */
  private async prune(today: string): Promise<void> {
    const cutoff = key(new Date(Date.parse(`${today}T12:00:00Z`) - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10))
    const old = await this.ctx.storage.list({ prefix: 'cycle:', end: cutoff })
    if (old.size) await this.ctx.storage.delete([...old.keys()])
  }
}
