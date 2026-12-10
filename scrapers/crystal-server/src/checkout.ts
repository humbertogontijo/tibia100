/**
 * The sparse checkout of Crystal Server every build here reads (`.cache/crystalserver`), at the
 * commit `@tibia100/data/crystal-server/spawns` pins. One path list for all builds, so running one
 * never drops the files another needs.
 */
import spawnsFile from '@tibia100/data/crystal-server/spawns'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const [repo, commit] = (spawnsFile.source as string).split('@') as [string, string]
export const CACHE = join(import.meta.dir, '..', '.cache', 'crystalserver')
const PATHS = [
  'data/items/items.xml',
  'data/global.lua',
  'data-global/scripts',
  'data-global/startup',
  'data-global/npc',
  'data-global/raids',
  'data-global/lib',
  'data-global/world/world.otbm',
  'data-global/world/world-npc.xml',
  'data-global/world/world-monster.xml',
]

function git(...args: string[]) {
  const r = spawnSync('git', args, { cwd: CACHE, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

/** Brings the checkout to the pinned commit; returns a path inside it. */
export function checkout(): (path: string) => string {
  mkdirSync(CACHE, { recursive: true })
  if (!existsSync(join(CACHE, '.git'))) {
    git('init', '-q')
    git('remote', 'add', 'origin', `https://github.com/${repo}.git`)
  }
  // Setting the paths first also brings in any added since the last checkout.
  git('sparse-checkout', 'set', '--no-cone', ...PATHS)
  if ((spawnSync('git', ['rev-parse', 'HEAD'], { cwd: CACHE, encoding: 'utf8' }).stdout ?? '').trim() !== commit) {
    git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', commit)
    git('checkout', '-q', commit)
  }
  return (p) => join(CACHE, p)
}

/** Every file under `dir` ending in `ext`. */
export function files(dir: string, ext: string, out: string[] = []): string[] {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f)
    if (statSync(p).isDirectory()) files(p, ext, out)
    else if (f.endsWith(ext)) out.push(p)
  }
  return out
}
