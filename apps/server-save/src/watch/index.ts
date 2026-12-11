/**
 * One server-save shard Worker: a cron and nothing else (no routes, no workers.dev URL).
 * `SHARD` says which share of the worlds it watches; see wrangler.watch.jsonc.
 */
import { SERVER_SAVE_STORE } from '@tibia100/tibiadata'
import { tick, type Store } from './tick'

export type ShardEnv = { SHARD: string; SERVER_SAVE_STORE: DurableObjectNamespace }

export default {
  async scheduled(_controller: ScheduledController, env: ShardEnv, ctx: ExecutionContext): Promise<void> {
    const shard = Number(env.SHARD)
    const store = env.SERVER_SAVE_STORE.get(env.SERVER_SAVE_STORE.idFromName(SERVER_SAVE_STORE)) as unknown as Store
    ctx.waitUntil(
      tick(store, shard).then(
        (msg) => console.log(`[server-save ${shard}] ${msg}`),
        (err: unknown) => console.error(`[server-save ${shard}] ${err instanceof Error ? err.message : String(err)}`),
      ),
    )
  },
}
