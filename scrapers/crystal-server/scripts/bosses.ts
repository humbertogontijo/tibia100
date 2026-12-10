/**
 * Where Crystal Server puts each bosstiary boss (`data/crystal-server/bosses.json`): world spawns,
 * raids (rare spawns included), boss rooms and scripted spawns, read from the datapack with the
 * patterns in `src/bosses.ts`. `{ source, bosses: { name: [x, y, z, kind, file][] } }`, the
 * strongest kind first. Bosses Crystal doesn't place are listed in `missing`.
 *
 * Usage: `bun run bosses` (shares the sparse checkout in `.cache/crystalserver` with `build`).
 */
import bosstiary from '@tibia100/data/tibia-wiki/bosstiary'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { BOSS_KINDS, readLua, readRaid, readWorldSpawns, type BossPoint } from '../src/bosses'
import { CACHE, checkout, commit, files, repo } from '../src/checkout'

const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'crystal-server', 'bosses.json')

const names = new Map((bosstiary as { name: string }[]).map((b) => [b.name.toLowerCase(), b.name]))
const want = (raw: string) => names.get(raw.trim().toLowerCase())

const at = checkout()
const rel = (p: string) => relative(CACHE, p)
const points: BossPoint[] = []
points.push(...readWorldSpawns(readFileSync(at('data-global/world/world-monster.xml'), 'utf8'), (n) => !!want(n), 'data-global/world/world-monster.xml').map((p) => ({ ...p, name: want(p.name)! })))
for (const f of files(at('data-global/raids'), '.xml')) points.push(...readRaid(readFileSync(f, 'utf8'), (n) => !!want(n), rel(f)).map((p) => ({ ...p, name: want(p.name)! })))
for (const dir of ['data-global/scripts', 'data-global/lib']) {
  for (const f of files(at(dir), '.lua')) points.push(...readLua(readFileSync(f, 'utf8'), want, rel(f)))
}

const rank = (k: string) => BOSS_KINDS.indexOf(k as never)
const bosses: Record<string, (number | string)[][]> = {}
for (const name of [...new Set(points.map((p) => p.name))].sort()) {
  const seen = new Set<string>()
  const mine = points
    .filter((p) => p.name === name)
    .sort((a, b) => rank(a.kind) - rank(b.kind))
    .filter((p) => {
      const k = p.pos.join(',')
      return !seen.has(k) && !!seen.add(k)
    })
  // Weaker kinds only where nothing stronger places the boss.
  const best = rank(mine[0]!.kind)
  bosses[name] = mine.filter((p) => rank(p.kind) === best || (best < rank('nearby') && rank(p.kind) < rank('nearby'))).map((p) => [...p.pos, p.kind, p.file])
}
const missing = [...names.values()].filter((n) => !bosses[n]).sort()
writeFileSync(OUT, JSON.stringify({ source: `${repo}@${commit}`, bosses, missing }, null, 1) + '\n')
const by = Object.fromEntries(BOSS_KINDS.map((k) => [k, Object.values(bosses).filter((v) => v[0]![3] === k).length]))
console.log(`bosses.json: ${Object.keys(bosses).length}/${names.size} bosses placed`, by, `missing ${missing.length}`)
