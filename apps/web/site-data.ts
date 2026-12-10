/**
 * Keeps `public/data` (the site data bundle, which git doesn't track) in step with what it's built
 * from: the auction facts and stats, the wiki catalog and the builder's own code.
 *
 * - `vite` / `vite build`: rebuilds first when any input changed since the last build. Only the
 *   stages whose inputs changed are rebuilt (see `STAGE_INPUTS`): a map change takes seconds.
 * - `vite` (dev): also watches the inputs and rebuilds + reloads the page when they change, so a
 *   bazaar sync running alongside shows up without restarting anything.
 *
 * Locking and freshness live in `packages/site-data/src/site/lock.ts` and are enforced by
 * `bun run site:data` itself, so the dev server, `vite build`, and manual `bun run site:data` runs
 * all share the same `.building` lock and `.inputs-<stage>` stamps. A waiter skips rebuilding when the
 * holder already brought the bundle up to date.
 *
 * CI runs `bun run site:data` itself, so this stays out of the way there.
 */
import { spawn } from 'node:child_process'
import { existsSync, watch, type FSWatcher } from 'node:fs'
import type { Plugin, ViteDevServer } from 'vite'
import {
  DEFAULT_SITE_OUT,
  REPO_ROOT,
  SITE_DATA_INPUTS,
  staleStages,
  waitUntilUnlocked,
} from '../../packages/site-data/src/site/lock.ts'

const DEBOUNCE_MS = 5_000
const LOCK_POLL_MS = 2_000

async function runBuild(log: (msg: string) => void, signal?: AbortSignal): Promise<boolean> {
  const waited = await waitUntilUnlocked(DEFAULT_SITE_OUT, {
    pollMs: LOCK_POLL_MS,
    signal,
    onWait: (holder) => log(`another process (pid ${holder}) is building the site data, waiting for it…`),
  })
  if (signal?.aborted) return false

  // The build we waited for may have already made the data fresh.
  if (!staleStages(DEFAULT_SITE_OUT).length) {
    if (waited) log('site data was rebuilt by the other process, skipping')
    return waited
  }

  const started = Date.now()
  log('site data is out of date, rebuilding (bun run site:data)…')
  return new Promise((resolve) => {
    // Its own process group, so stopping it also stops the builder `bun run` starts.
    const child = spawn('bun', ['run', 'site:data'], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'ignore', 'pipe'],
      detached: true,
    })
    const stop = () => {
      try {
        if (child.pid) process.kill(-child.pid, 'SIGTERM')
      } catch {
        // already exited
      }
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
  function refresh(server?: ViteDevServer, signal?: AbortSignal): Promise<boolean> {
    if (signal?.aborted) return Promise.resolve(false)
    if (building) {
      again = true
      return building
    }
    if (!staleStages(DEFAULT_SITE_OUT).length) return Promise.resolve(false)
    building = runBuild(log, signal).then(async (ok) => {
      building = null
      if (signal?.aborted) return false
      if (ok) server?.ws.send({ type: 'full-reload' })
      if (again) {
        again = false
        return refresh(server, signal)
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
      const ac = new AbortController()
      // Serve right away; the page reloads itself once fresh data is written.
      void refresh(server, ac.signal)
      let timer: ReturnType<typeof setTimeout> | undefined
      const watchers: FSWatcher[] = []
      for (const dir of SITE_DATA_INPUTS) {
        if (!existsSync(dir)) continue
        watchers.push(
          watch(dir, { recursive: true }, () => {
            clearTimeout(timer)
            timer = setTimeout(() => void refresh(server, ac.signal), DEBOUNCE_MS)
          }),
        )
      }
      server.httpServer?.once('close', () => {
        ac.abort()
        clearTimeout(timer)
        for (const w of watchers) w.close()
      })
    },
  }
}
