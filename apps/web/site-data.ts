/**
 * Keeps `public/data` (the site data bundle, which git doesn't track) in step with what it's built
 * from: the auction facts and stats, the wiki catalog and the builder's own code.
 *
 * - `vite` / `vite build`: rebuilds first when any input changed since the last build.
 * - `vite` (dev): also watches the inputs and rebuilds + reloads the page when they change, so a
 *   bazaar sync running alongside shows up without restarting anything.
 *
 * Staleness is a fingerprint of every input file's path, size and mtime, saved next to the data.
 * CI runs `bun run site:data` itself, so this stays out of the way there.
 *
 * One build at a time across processes (dev server, `vite build`, …): a lock file next to the data
 * names the process building, and the others wait for it. A build stops with the process that
 * started it.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin, ViteDevServer } from 'vite'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'apps', 'web', 'public', 'data')
const STAMP = join(OUT, '.inputs')
const LOCK = join(OUT, '.building')
const LOCK_POLL_MS = 2_000
const INPUTS = [
  join(ROOT, 'data'),
  join(ROOT, 'scrapers', 'tibia-wiki', 'generated', 'v1'),
  // The wiki's event parser the builder runs.
  join(ROOT, 'scrapers', 'tibia-wiki', 'src'),
  join(ROOT, 'scrapers', 'game-ids', 'generated'),
  join(ROOT, 'packages', 'bazaar-data', 'src'),
  // The completion point rules the site data's score distribution uses.
  join(ROOT, 'packages', 'shared', 'src'),
]
const DEBOUNCE_MS = 5_000

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (!e.name.endsWith('.test.ts')) out.push(p)
  }
}

function fingerprint(): string {
  const files: string[] = []
  for (const dir of INPUTS) walk(dir, files)
  const h = createHash('sha1')
  for (const f of files.sort()) {
    const s = statSync(f)
    h.update(`${relative(ROOT, f)}\0${s.size}\0${Math.floor(s.mtimeMs)}\n`)
  }
  return h.digest('hex')
}

const isFresh = (fp: string) =>
  existsSync(join(OUT, 'catalog.json')) && existsSync(STAMP) && readFileSync(STAMP, 'utf8').trim() === fp

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Takes the build lock; false while another live process holds it (a dead holder's is taken over). */
function lock(): boolean {
  try {
    writeFileSync(LOCK, String(process.pid), { flag: 'wx' })
    return true
  } catch {
    const holder = Number(readFileSync(LOCK, 'utf8'))
    if (holder && holder !== process.pid && alive(holder)) return false
    unlinkSync(LOCK)
    return lock()
  }
}

function unlock(): void {
  try {
    if (Number(readFileSync(LOCK, 'utf8')) === process.pid) unlinkSync(LOCK)
  } catch {
    // already gone
  }
}

/** Waits while another process is building, so we don't start a second build of the same data. */
async function waitForLock(log: (msg: string) => void): Promise<void> {
  let told = false
  while (!lock()) {
    if (!told) log('another process is building the site data, waiting for it…')
    told = true
    await new Promise((r) => setTimeout(r, LOCK_POLL_MS))
  }
}

async function runBuild(log: (msg: string) => void): Promise<boolean> {
  await waitForLock(log)
  // The build we waited for may have made the data fresh.
  const fp = fingerprint()
  if (isFresh(fp)) {
    unlock()
    return false
  }
  const started = Date.now()
  log('site data is out of date, rebuilding (bun run site:data)…')
  return new Promise((resolve) => {
    // Its own process group, so stopping it also stops the builder `bun run` starts.
    const child = spawn('bun', ['run', 'site:data'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'], detached: true })
    const stop = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM')
      } catch {
        // already exited
      }
      unlock()
    }
    // On Ctrl+C or a kill, stop the build too (it's in its own process group, so the terminal's
    // signal doesn't reach it), then let the signal do what it would have done.
    // Raised again once we're unhooked: other listeners (e.g. `signal-exit`) only end the process
    // when they're the last one, and we were there when they checked.
    const onSignal = (sig: NodeJS.Signals) => {
      stop()
      release()
      setImmediate(() => process.kill(process.pid, sig))
    }
    const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP']
    const release = () => {
      process.off('exit', stop)
      for (const sig of signals) process.off(sig, onSignal)
      unlock()
    }
    process.once('exit', stop)
    for (const sig of signals) process.on(sig, onSignal)
    let err = ''
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => {
      release()
      log(`site data build failed to start: ${e.message}`)
      resolve(false)
    })
    child.on('close', (code) => {
      release()
      if (code === 0) {
        writeFileSync(STAMP, `${fp}\n`)
        log(`site data rebuilt in ${((Date.now() - started) / 1000).toFixed(1)}s`)
        resolve(true)
      } else {
        log(`site data build failed (exit ${code}):\n${err.trim().split('\n').slice(-15).join('\n')}`)
        resolve(false)
      }
    })
  })
}

export function siteData(): Plugin {
  const skip = Boolean(process.env.CI) || process.env.SITE_DATA === 'skip'
  let building: Promise<boolean> | null = null
  let again = false
  let log = (msg: string) => console.log(`[site-data] ${msg}`)

  /** Rebuild when stale; a change during a build queues one more pass. */
  function refresh(server?: ViteDevServer): Promise<boolean> {
    if (building) {
      again = true
      return building
    }
    if (isFresh(fingerprint())) return Promise.resolve(false)
    building = runBuild(log).then(async (ok) => {
      building = null
      if (ok) server?.ws.send({ type: 'full-reload' })
      if (again) {
        again = false
        return refresh(server)
      }
      return ok
    })
    return building
  }

  return {
    name: 'site-data',
    async buildStart() {
      if (skip || this.meta.watchMode) return
      await refresh()
    },
    async configureServer(server) {
      if (skip) return
      log = (msg) => server.config.logger.info(`[site-data] ${msg}`, { timestamp: true })
      // Serve right away; the page reloads itself once fresh data is written.
      void refresh(server)
      let timer: ReturnType<typeof setTimeout> | undefined
      const watchers: FSWatcher[] = []
      for (const dir of INPUTS) {
        if (!existsSync(dir)) continue
        watchers.push(
          watch(dir, { recursive: true }, () => {
            clearTimeout(timer)
            timer = setTimeout(() => void refresh(server), DEBOUNCE_MS)
          }),
        )
      }
      server.httpServer?.once('close', () => {
        clearTimeout(timer)
        for (const w of watchers) w.close()
      })
    },
  }
}
