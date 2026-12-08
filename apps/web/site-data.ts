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
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin, ViteDevServer } from 'vite'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = join(ROOT, 'apps', 'web', 'public', 'data')
const STAMP = join(OUT, '.inputs')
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

function runBuild(log: (msg: string) => void): Promise<boolean> {
  const fp = fingerprint()
  const started = Date.now()
  log('site data is out of date, rebuilding (bun run site:data)…')
  return new Promise((resolve) => {
    const child = spawn('bun', ['run', 'site:data'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => {
      log(`site data build failed to start: ${e.message}`)
      resolve(false)
    })
    child.on('close', (code) => {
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
