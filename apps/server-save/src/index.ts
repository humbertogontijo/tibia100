/**
 * One server-save shard Worker: a cron and nothing else (no routes, no workers.dev URL).
 * `SHARD` says which share of the worlds it watches; see wrangler.jsonc.
 */
import { tick, type ShardEnv } from './tick'

export default {
  async scheduled(_controller: ScheduledController, env: ShardEnv, ctx: ExecutionContext): Promise<void> {
    const shard = Number(env.SHARD)
    ctx.waitUntil(
      tick(env, shard).then(
        (msg) => console.log(`[server-save ${shard}] ${msg}`),
        (err: unknown) => console.error(`[server-save ${shard}] ${err instanceof Error ? err.message : String(err)}`),
      ),
    )
  },
}
