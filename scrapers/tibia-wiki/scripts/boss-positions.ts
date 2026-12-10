/**
 * Where TibiaWiki puts each bosstiary boss (`data/tibia-wiki/boss-positions.json`), from the
 * `{{Mapper Coords|x|y|z}}` pins editors write:
 *
 * - `location`: pins in the boss's infobox `location`: where the wiki says you find it.
 * - `page`: pins anywhere else on the boss's page (notes, a location section).
 * - `place`: the boss's page has none, so the pins of the places its `location` links to (the
 *   place's infobox `location`, else its first pin). An area, not the boss's spot.
 *
 * `{ bosses: { name: [x, y, z, kind, page][] }, missing: string[] }`. Page text is cached in
 * `.cache/boss-pages.json`; delete it to fetch again.
 *
 * Usage: `bun run boss-positions`
 */
import bosstiary from '@tibia100/data/tibia-wiki/bosstiary'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { linkTargets, mapperCoords, pages, type Page } from '../src/fetch/wikiPages'

const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'boss-positions.json')
const CACHE = join(import.meta.dir, '..', '.cache', 'boss-pages.json')

export const WIKI_BOSS_KINDS = ['location', 'page', 'place'] as const
type Kind = (typeof WIKI_BOSS_KINDS)[number]
type Pin = [number, number, number, Kind, string]

/** The infobox's `| location = …` value (up to the next field or the infobox's end). */
export function infoboxLocation(text: string): string {
  return text.match(/\|\s*location\s*=([\s\S]*?)(?=\n\s*\|\s*\w+\s*=|\n\}\})/)?.[1] ?? ''
}

async function cached(titles: string[]): Promise<Map<string, Page>> {
  const store: Record<string, Page | null> = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {}
  const need = titles.filter((t) => !(t in store))
  if (need.length) {
    const got = await pages(need)
    for (const t of need) store[t] = got.get(t) ?? null
    mkdirSync(join(CACHE, '..'), { recursive: true })
    writeFileSync(CACHE, JSON.stringify(store))
  }
  return new Map(titles.flatMap((t) => (store[t] ? [[t, store[t]!] as const] : [])))
}

if (import.meta.main) {
  const bosses = bosstiary as { name: string; location: string | null }[]
  const bossPages = await cached(bosses.map((b) => b.name))

  const out: Record<string, Pin[]> = {}
  const wantPlaces = new Map<string, string[]>()
  for (const b of bosses) {
    const page = bossPages.get(b.name)
    const text = page?.text ?? ''
    const loc = page ? infoboxLocation(text) : (b.location ?? '')
    const title = page?.title ?? b.name
    const pins: Pin[] = mapperCoords(loc).map((p) => [...p, 'location', title])
    if (!pins.length) pins.push(...mapperCoords(text).map((p): Pin => [...p, 'page', title]))
    if (pins.length) out[b.name] = pins
    else wantPlaces.set(b.name, linkTargets(loc))
  }

  const places = await cached([...new Set([...wantPlaces.values()].flat())])
  for (const [name, links] of wantPlaces) {
    const pins: Pin[] = []
    for (const l of links) {
      const p = places.get(l)
      if (!p) continue
      const own = mapperCoords(infoboxLocation(p.text))
      for (const c of own.length ? own : mapperCoords(p.text).slice(0, 1)) pins.push([...c, 'place', p.title])
    }
    if (pins.length) out[name] = pins
  }

  const seen = (pins: Pin[]) => pins.filter((p, i) => pins.findIndex((q) => q[0] === p[0] && q[1] === p[1] && q[2] === p[2]) === i)
  const sorted = Object.fromEntries(Object.keys(out).sort().map((n) => [n, seen(out[n]!)]))
  const missing = bosses.map((b) => b.name).filter((n) => !out[n]).sort()
  writeFileSync(OUT, JSON.stringify({ source: 'tibia.fandom.com', bosses: sorted, missing }, null, 1) + '\n')
  const by = Object.fromEntries(WIKI_BOSS_KINDS.map((k) => [k, Object.values(sorted).filter((v) => v[0]![3] === k).length]))
  console.log(`boss-positions.json: ${Object.keys(sorted).length}/${bosses.length} bosses placed`, by, `missing ${missing.length}`)
}
