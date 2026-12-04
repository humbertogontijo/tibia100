/**
 * Watch today's server save and write `data/server-save/<date>.json` (+ `latest.json`).
 *
 *   bun run src/cli.ts           # exits unless SS is within the run window
 *   bun run src/cli.ts --force   # ignore the window (still waits for SS)
 *
 * Polls TibiaData once per POLL_MS (its /v5/worlds response is cached for 60s, so faster
 * polling only re-reads the same snapshot).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  TIBIADATA_WORLDS_URL,
  berlinDate,
  isSettled,
  newCycle,
  observe,
  parseWorldsResponse,
  serverSaveAt,
  type ServerSaveCycle,
} from './watch'

const env = (key: string, fallback: number) => {
  const v = Number(process.env[key])
  return Number.isFinite(v) && v > 0 ? v : fallback
}
const MIN = 60_000
const POLL_MS = env('SERVER_SAVE_POLL_MS', 60_000)
/** Start this long before SS when the run comes up early. */
const PRE_ROLL_MS = 3 * MIN
/** Only run when SS is at most this far ahead (cron fires twice a day to cover CET/CEST). */
const MAX_LEAD_MS = env('SERVER_SAVE_MAX_LEAD_MIN', 75) * MIN
/** Skip when SS was longer ago than this (nothing left to see). */
const MAX_LATE_MS = env('SERVER_SAVE_MAX_LATE_MIN', 60) * MIN
/** Don't declare done before this, so slow worlds that still read "online" can flip. */
const SETTLE_MS = 15 * MIN
/** Hard stop. */
const DEADLINE_MS = env('SERVER_SAVE_DEADLINE_MIN', 180) * MIN

const REPO_ROOT = resolve(import.meta.dir, '../../..')
const OUT_DIR = join(REPO_ROOT, 'data', 'server-save')

const force = process.argv.includes('--force')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)))
const log = (msg: string) => console.log(`[server-save ${new Date().toISOString()}] ${msg}`)

function write(cycle: ServerSaveCycle) {
  mkdirSync(OUT_DIR, { recursive: true })
  const body = `${JSON.stringify(cycle, null, 2)}\n`
  writeFileSync(join(OUT_DIR, `${cycle.date}.json`), body)
  writeFileSync(join(OUT_DIR, 'latest.json'), body)
}

async function fetchSnapshot() {
  const res = await fetch(TIBIADATA_WORLDS_URL, {
    headers: { accept: 'application/json', 'user-agent': 'tibia-true-face server-save watcher' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return parseWorldsResponse(await res.json())
}

async function main() {
  const now = new Date()
  let date = berlinDate(now)
  // Past today's window: the next one to watch is tomorrow's.
  if (now.getTime() - serverSaveAt(date).getTime() > MAX_LATE_MS) {
    date = berlinDate(new Date(serverSaveAt(date).getTime() + 24 * 60 * MIN))
  }
  const ss = serverSaveAt(date).getTime()
  const file = join(OUT_DIR, `${date}.json`)

  if (existsSync(file) && (JSON.parse(readFileSync(file, 'utf8')) as ServerSaveCycle).complete) {
    log(`${date} already recorded; nothing to do`)
    return
  }
  if (!force && ss - now.getTime() > MAX_LEAD_MS) {
    log(`SS ${new Date(ss).toISOString()} is ${Math.round((ss - now.getTime()) / MIN)}m away; the other schedule covers it`)
    return
  }

  const wait = ss - PRE_ROLL_MS - Date.now()
  if (wait > 0) {
    log(`waiting ${Math.round(wait / MIN)}m for SS at ${new Date(ss).toISOString()}`)
    await sleep(wait)
  }

  const cycle = newCycle(date, new Date())
  let lastObservedAt = ''
  let failures = 0
  while (Date.now() < ss + DEADLINE_MS) {
    try {
      const snap = await fetchSnapshot()
      failures = 0
      if (snap.observedAt !== lastObservedAt) {
        lastObservedAt = snap.observedAt
        const booted = observe(cycle, snap)
        const recs = Object.values(cycle.worlds)
        const offline = recs.filter((r) => r.offlineAt && !r.bootedAt).length
        if (booted.length) log(`booted: ${booted.join(', ')}`)
        log(`snapshot ${snap.observedAt}: ${offline} offline, ${recs.filter((r) => r.bootedAt).length} booted`)
        if (booted.length) write(cycle)
      }
      if (isSettled(cycle, new Date(), SETTLE_MS)) {
        cycle.complete = true
        break
      }
    } catch (err) {
      failures++
      log(`fetch failed (${failures}): ${err instanceof Error ? err.message : String(err)}`)
    }
    // Back off on errors (max 5 min) so we stay well inside TibiaData's limits.
    await sleep(failures ? Math.min(5 * MIN, POLL_MS * 2 ** failures) : POLL_MS)
  }

  const missing = Object.entries(cycle.worlds).filter(([, r]) => r.offlineAt && !r.bootedAt)
  if (!cycle.complete) log(`deadline reached; still offline: ${missing.map(([n]) => n).join(', ') || 'none'}`)
  const neverOffline = Object.entries(cycle.worlds).filter(([, r]) => !r.offlineAt)
  if (neverOffline.length) log(`never seen offline (missed or skipped SS): ${neverOffline.map(([n]) => n).join(', ')}`)
  cycle.complete = true
  write(cycle)
  log(`wrote ${file}`)
}

await main()
