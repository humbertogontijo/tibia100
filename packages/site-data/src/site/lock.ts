/**
 * Cross-process build lock and input freshness check for the site data bundle.
 *
 * Shared by `bun run site:data` (`packages/site-data/src/cli.ts`) and the Vite dev/build plugin
 * (`apps/web/site-data.ts`) so only one `build-site` runs at a time for a given output directory,
 * and a waiter skips rebuilding when the holder already brought the bundle up to date.
 *
 * Uses only `node:*` built-ins so both Bun and Node (Vite) can import it directly.
 */
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..')
export const DEFAULT_SITE_OUT = join(REPO_ROOT, 'apps', 'web', 'public', 'data')

export const LOCK_FILE = '.building'
const RECLAIM_FILE = '.building.reclaim'
const DEFAULT_POLL_MS = 1_000
/** Grace window for a brand-new lock file whose holder hasn't flushed its PID yet. */
const FRESH_EMPTY_LOCK_MS = 5_000
const STALE_RECLAIM_MS = 10_000

/**
 * The bundle is built in two stages, each redone only when one of its own inputs changed:
 *
 * - `world`: the map's files (`world.ts`). Crystal Server, the client's map data, the subareas, the
 *   kill statistics and the wiki's creatures; seconds to build.
 * - `bazaar`: the catalog and the bazaar's Parquet files (`write.ts`). The wiki catalog, the game
 *   ids and the auctions; this is the long one.
 *
 * Inputs are files or folders. `exclude` takes files out of a folder input, so code only the other
 * stage runs doesn't make this one stale.
 */
export type SiteDataStage = 'world' | 'bazaar'

export type StageInputs = { include: readonly string[]; exclude?: readonly string[] }

const r = (...p: string[]) => join(REPO_ROOT, ...p)
const SITE_SRC = r('packages', 'site-data', 'src')
const SHARED_SRC = r('packages', 'shared', 'src')

export const STAGE_INPUTS: Record<SiteDataStage, StageInputs> = {
  world: {
    include: [
      r('data', 'crystal-server'),
      r('data', 'subareas'),
      r('data', 'kill-stats'),
      r('data', 'tibia-client', 'mapdata.json'),
      r('data', 'tibia-wiki'),
      r('scrapers', 'tibia-bazaar', 'src', 'canon.ts'),
      SITE_SRC,
      SHARED_SRC,
    ],
  },
  bazaar: {
    include: [
      r('data', 'tibia-bazaar', 'auctions'),
      r('data', 'tibia-bazaar', 'derived'),
      r('data', 'tibia-wiki'),
      r('data', 'tibia-draptor'),
      r('data', 'tibia-client', 'staticdata.json'),
      r('data', 'crystal-server', 'crystal.json'),
      // The wiki's event parser the builder runs.
      r('scrapers', 'tibia-wiki', 'src'),
      r('scrapers', 'tibia-bazaar', 'src'),
      SITE_SRC,
      // The completion point rules the site data's score distribution uses.
      SHARED_SRC,
    ],
    exclude: [
      r('data', 'tibia-wiki', 'boss-positions.json'),
      r('data', 'tibia-wiki', 'creature-images.json'),
      join(SITE_SRC, 'site', 'world.ts'),
      join(SITE_SRC, 'site', 'bossPins.ts'),
    ],
  },
}

export const SITE_DATA_STAGES = Object.keys(STAGE_INPUTS) as SiteDataStage[]

/** Every input of every stage: what the dev server watches. */
export const SITE_DATA_INPUTS = [...new Set(SITE_DATA_STAGES.flatMap((s) => STAGE_INPUTS[s].include))]

/** A file each stage always writes: a stamp without it means the output was deleted. */
const STAGE_OUTPUT: Record<SiteDataStage, string> = { world: 'spawns.json', bazaar: 'catalog.json' }

export const stampFile = (stage: SiteDataStage) => `.inputs-${stage}`

function walk(path: string, out: string[]): void {
  if (!existsSync(path)) return
  if (!statSync(path).isDirectory()) {
    out.push(path)
    return
  }
  for (const e of readdirSync(path, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const p = join(path, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (!e.name.endsWith('.test.ts')) out.push(p)
  }
}

/** Content hashes by path, kept while a file's size and mtime stay the same (one process). */
const contentHashes = new Map<string, { size: number; mtimeMs: number; hash: string }>()

function contentHash(path: string): string {
  const s = statSync(path)
  const known = contentHashes.get(path)
  if (known && known.size === s.size && known.mtimeMs === s.mtimeMs) return known.hash
  const hash = createHash('sha1').update(readFileSync(path)).digest('hex')
  contentHashes.set(path, { size: s.size, mtimeMs: s.mtimeMs, hash })
  return hash
}

/**
 * Fingerprint of every input file's path and contents. Contents, not mtimes: a fresh checkout (CI)
 * gives every file a new mtime, and a bundle restored from the Actions cache must still count as
 * built from the same inputs.
 */
export function siteDataFingerprint(inputs: StageInputs, root = REPO_ROOT): string {
  const files: string[] = []
  for (const p of inputs.include) walk(p, files)
  const skip = new Set(inputs.exclude ?? [])
  const h = createHash('sha1')
  for (const f of [...new Set(files)].sort()) {
    if (skip.has(f)) continue
    try {
      h.update(`${relative(root, f)}\0${contentHash(f)}\n`)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
  }
  return h.digest('hex')
}

export type StageFingerprints = Record<SiteDataStage, string>

export function stageFingerprints(inputs: Record<SiteDataStage, StageInputs> = STAGE_INPUTS, root = REPO_ROOT): StageFingerprints {
  return Object.fromEntries(SITE_DATA_STAGES.map((s) => [s, siteDataFingerprint(inputs[s], root)])) as StageFingerprints
}

/** The stages whose output is missing or was built from other inputs. */
export function staleStages(outDir: string, fps: StageFingerprints = stageFingerprints()): SiteDataStage[] {
  return SITE_DATA_STAGES.filter((stage) => {
    const stampPath = join(outDir, stampFile(stage))
    if (!existsSync(join(outDir, STAGE_OUTPUT[stage])) || !existsSync(stampPath)) return true
    try {
      return readFileSync(stampPath, 'utf8').trim() !== fps[stage]
    } catch {
      return true
    }
  })
}

export function writeStageStamp(outDir: string, stage: SiteDataStage, fp: string): void {
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, stampFile(stage)), `${fp}\n`)
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function readLockPid(lockPath: string): { pid: number | null; ageMs: number } | null {
  try {
    const raw = readFileSync(lockPath, 'utf8').trim()
    const ageMs = Date.now() - statSync(lockPath).mtimeMs
    const pid = Number(raw)
    return { pid: Number.isInteger(pid) && pid > 0 ? pid : null, ageMs }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Returns the live PID currently holding the build lock for `outDir`, or `null` if unlocked/stale. */
export function readLockHolder(outDir: string): number | null {
  const info = readLockPid(join(outDir, LOCK_FILE))
  if (!info || info.pid == null) return null
  return isProcessAlive(info.pid) ? info.pid : null
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolveSleep) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolveSleep()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolveSleep()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Waits while another live process holds `<outDir>/.building`, without acquiring the lock itself.
 * Returns `true` if it waited for a live holder, `false` if no live build was running.
 */
export async function waitUntilUnlocked(
  outDir: string,
  options: { pollMs?: number; onWait?: (holder: number) => void; signal?: AbortSignal } = {},
): Promise<boolean> {
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS
  let waited = false
  let lastHolder: number | null = null
  while (!options.signal?.aborted) {
    const holder = readLockHolder(outDir)
    if (holder == null) return waited
    waited = true
    if (holder !== lastHolder) {
      lastHolder = holder
      options.onWait?.(holder)
    }
    await sleep(pollMs, options.signal)
  }
  return waited
}

/** Serializes stale-lock removal so two waiters can't unlink a newly acquired lock. */
function tryReclaimStaleLock(outDir: string): boolean {
  const lockPath = join(outDir, LOCK_FILE)
  const reclaimPath = join(outDir, RECLAIM_FILE)
  try {
    writeFileSync(reclaimPath, `${process.pid}\n`, { flag: 'wx' })
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    const info = readLockPid(reclaimPath)
    if (info && info.ageMs > STALE_RECLAIM_MS && (info.pid == null || !isProcessAlive(info.pid))) {
      try {
        unlinkSync(reclaimPath)
      } catch {
        // another process already removed it
      }
    }
    return false
  }
  try {
    const info = readLockPid(lockPath)
    if (!info) return true
    if (info.pid != null && isProcessAlive(info.pid)) return false
    if (info.pid == null && info.ageMs < FRESH_EMPTY_LOCK_MS) return false
    try {
      unlinkSync(lockPath)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    return true
  } finally {
    try {
      unlinkSync(reclaimPath)
    } catch {
      // already gone
    }
  }
}

/**
 * Acquires `<outDir>/.building` exclusively, waiting while another live process holds it.
 * Dead holders' locks are reclaimed safely. Returns a `release()` callback that removes the lock
 * and unregisters signal/exit cleanup handlers.
 */
export async function acquireBuildLock(
  outDir: string,
  options: { pollMs?: number; onWait?: (holder: number) => void } = {},
): Promise<() => void> {
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS
  const lockPath = join(outDir, LOCK_FILE)
  mkdirSync(outDir, { recursive: true })

  let lastHolder: number | null = null
  for (;;) {
    try {
      writeFileSync(lockPath, `${process.pid}\n`, { flag: 'wx' })
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
      const info = readLockPid(lockPath)
      if (!info) continue
      if (info.pid != null && isProcessAlive(info.pid)) {
        if (info.pid !== lastHolder) {
          lastHolder = info.pid
          options.onWait?.(info.pid)
        }
        await sleep(pollMs)
        continue
      }
      if (info.pid == null && info.ageMs < FRESH_EMPTY_LOCK_MS) {
        await sleep(pollMs)
        continue
      }
      if (!tryReclaimStaleLock(outDir)) {
        await sleep(pollMs)
      }
    }
  }

  let released = false
  const unlock = () => {
    if (released) return
    released = true
    try {
      if (Number(readFileSync(lockPath, 'utf8').trim()) === process.pid) unlinkSync(lockPath)
    } catch {
      // already gone
    }
  }

  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']
  const onSignal = (sig: NodeJS.Signals) => {
    release()
    setImmediate(() => process.kill(process.pid, sig))
  }
  const release = () => {
    process.off('exit', unlock)
    for (const sig of signals) process.off(sig, onSignal)
    unlock()
  }

  process.once('exit', unlock)
  for (const sig of signals) process.on(sig, onSignal)
  return release
}

/** Removes leftover `.build-<pid>-*` staging directories whose owner process is no longer alive. */
export function cleanStaleBuildDirs(outDir: string): number {
  if (!existsSync(outDir)) return 0
  let removed = 0
  for (const entry of readdirSync(outDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const match = /^\.build-(\d+)-/.exec(entry.name)
    if (!match) continue
    const pid = Number(match[1])
    if (pid === process.pid || isProcessAlive(pid)) continue
    rmSync(join(outDir, entry.name), { recursive: true, force: true })
    removed++
  }
  return removed
}
