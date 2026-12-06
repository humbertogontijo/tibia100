/**
 * Watch today's server save and write `data/server-save/<date>.json` (+ `latest.json`).
 *
 *   bun run src/cli.ts           # exits unless SS is within the run window
 *   bun run src/cli.ts --force   # ignore the window (still waits for SS)
 *
 * GitHub's cron is best-effort (runs can start hours late), so the workflow fires hourly and the
 * first run inside the lead window keeps the runner until SS. A run that finds today's SS passed
 * unwatched writes a `missed` marker and exits 1, once.
 *
 * Polls TibiaData once per POLL_MS (its /v5/worlds response is cached for 60s, so faster
 * polling only re-reads the same snapshot). With SERVER_SAVE_PUSH=1 boots are committed and
 * pushed as they come in (throttled), so the site sees them minutes after each world is up.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  TIBIADATA_WORLDS_URL,
  berlinDate,
  isSettled,
  newCycle,
  observe,
  parseWorldsResponse,
  planRun,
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
/**
 * Keep the runner when SS is at most this far ahead. Lead + DEADLINE must stay under the job's
 * timeout (GitHub-hosted runners cap a job at 6h).
 */
const MAX_LEAD_MS = env('SERVER_SAVE_MAX_LEAD_MIN', 240) * MIN
/** Skip when SS was longer ago than this (nothing left to see). */
const MAX_LATE_MS = env('SERVER_SAVE_MAX_LATE_MIN', 60) * MIN
/** Don't declare done before this, so slow worlds that still read "online" can flip. */
const SETTLE_MS = 15 * MIN
/** Hard stop. */
const DEADLINE_MS = env('SERVER_SAVE_DEADLINE_MIN', 90) * MIN
/** Min gap between mid-watch pushes. */
const PUSH_EVERY_MS = 2 * MIN
const PUSH = process.env.SERVER_SAVE_PUSH === '1'

const REPO_ROOT = resolve(import.meta.dir, '../../..')
const OUT_DIR = join(REPO_ROOT, 'data', 'server-save')

const force = process.argv.includes('--force')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)))
const log = (msg: string) => console.log(`[server-save ${new Date().toISOString()}] ${msg}`)

const fileOf = (date: string) => join(OUT_DIR, `${date}.json`)

function read(date: string): ServerSaveCycle | null {
  try {
    return JSON.parse(readFileSync(fileOf(date), 'utf8')) as ServerSaveCycle
  } catch {
    return null
  }
}

function write(cycle: ServerSaveCycle, { latest = true } = {}) {
  mkdirSync(OUT_DIR, { recursive: true })
  const body = `${JSON.stringify(cycle, null, 2)}\n`
  writeFileSync(fileOf(cycle.date), body)
  if (latest) writeFileSync(join(OUT_DIR, 'latest.json'), body)
}

function git(...args: string[]): boolean {
  const r = Bun.spawnSync(['git', ...args], { cwd: REPO_ROOT, stdout: 'inherit', stderr: 'inherit' })
  return r.exitCode === 0
}

let lastPushAt = 0
/**
 * Commit + push what's written so far (no-op unless SERVER_SAVE_PUSH=1). Returns false when
 * throttled, so the caller retries on a later poll.
 */
function publish(date: string, { force = false } = {}): boolean {
  if (!PUSH) return true
  if (!force && Date.now() - lastPushAt < PUSH_EVERY_MS) return false
  lastPushAt = Date.now()
  git('add', 'data/server-save')
  if (Bun.spawnSync(['git', 'diff', '--staged', '--quiet'], { cwd: REPO_ROOT }).exitCode === 0) return true
  if (!git('commit', '-q', '-m', `chore: server save boot times ${date}`)) return true
  for (let i = 0; i < 3; i++) {
    if (git('pull', '-q', '--rebase') && git('push', '-q')) return true
  }
  log('push failed; the workflow commits what is left at the end')
  return true
}

async function fetchSnapshot() {
  const res = await fetch(TIBIADATA_WORLDS_URL, {
    headers: { accept: 'application/json', 'user-agent': 'tibia100 server-save watcher' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return parseWorldsResponse(await res.json())
}

async function main() {
  const now = new Date()
  const plan = planRun(now, (d) => read(d)?.complete === true, { maxLeadMs: MAX_LEAD_MS, maxLateMs: MAX_LATE_MS, force })
  const { date } = plan
  const ss = serverSaveAt(date).getTime()
  const file = fileOf(date)

  if (plan.action === 'done') {
    log(`${date} already recorded; nothing to do`)
    return
  }
  if (plan.action === 'later') {
    log(`SS ${new Date(ss).toISOString()} is ${Math.round(plan.leadMs / MIN)}m away; a later run takes it`)
    return
  }
  if (plan.action === 'missed') {
    // Not in latest.json: the site keeps showing the last real cycle (and falls back to 10:00).
    write({ ...newCycle(date, now), complete: true, missed: true }, { latest: false })
    log(`::error::server save ${date} was missed: no run started within ${MAX_LEAD_MS / MIN}m before SS`)
    process.exitCode = 1
    return
  }

  const wait = ss - PRE_ROLL_MS - Date.now()
  if (wait > 0) {
    log(`waiting ${Math.round(wait / MIN)}m for SS at ${new Date(ss).toISOString()}`)
    await sleep(wait)
  }

  // Resume a cycle an earlier (cancelled/crashed) run started, so its boots aren't lost.
  const prior = read(date)
  const cycle = prior && !prior.complete ? prior : newCycle(date, new Date())
  if (prior && !prior.complete) log(`resuming ${date} (${Object.values(prior.worlds).filter((r) => r.bootedAt).length} booted)`)
  let lastObservedAt = ''
  let failures = 0
  let unpublished = false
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
        if (booted.length) {
          write(cycle)
          unpublished = true
        }
      }
      if (unpublished && publish(date)) unpublished = false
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
  publish(date, { force: true })
}

await main()
