/**
 * Crystal Server's spawns (every creature placement, with its floor), from the same commit as
 * `@tibia100/data/crystal-server/spawns`, cached in `.cache/spawns-<commit>.json`.
 */
import spawnsFile from '@tibia100/data/crystal-server/spawns'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type Placement = { name: string; x: number; y: number; z: number }

export async function loadSpawns(): Promise<Placement[]> {
  const [repo, commit] = (spawnsFile.source as string).split('@') as [string, string]
  const cache = join(import.meta.dir, '..', '.cache', `spawns-${commit}.json`)
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8')) as Placement[]
  const res = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/data-global/world/world-monster.xml`)
  if (!res.ok) throw new Error(`world-monster.xml: HTTP ${res.status}`)
  const xml = await res.text()
  const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]
  const out: Placement[] = []
  for (const block of xml.matchAll(/<monster\s+centerx="(\d+)"\s+centery="(\d+)"\s+centerz="(\d+)"[^>]*>([\s\S]*?)<\/monster>\s*(?=<monster\s+centerx|<\/monsters>)/g)) {
    const [cx, cy, cz] = [Number(block[1]), Number(block[2]), Number(block[3])]
    for (const m of block[4]!.matchAll(/<monster\s[^>]*\/>/g)) {
      const name = attr(m[0], 'name')
      if (!name) continue
      // x and y are offsets from the spawn's center; z is the floor itself.
      out.push({ name, x: cx + Number(attr(m[0], 'x') ?? 0), y: cy + Number(attr(m[0], 'y') ?? 0), z: Number(attr(m[0], 'z') ?? cz) })
    }
  }
  if (out.length < 1000) throw new Error(`world-monster.xml changed shape: only ${out.length} spawns parsed`)
  writeFileSync(cache, JSON.stringify(out))
  return out
}
