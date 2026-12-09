/**
 * TibiaWiki pins for subareas: for each subarea, the wiki page named like it (its name, its alias,
 * or its name without the area's name in front: "Kazordoon Dwarf Mines" → "Dwarf Mines"), following
 * redirects (the wiki redirects many official subarea names to its own page names). The pins are the
 * `{{Mapper Coords|x|y|z}}` in the page's infobox `location`, or else the page's first one. Written
 * to `.cache/wiki-pins.json`, with the creatures that live there: the page's `{{CreatureList}}` and
 * every bestiary or bosstiary creature whose wiki `location` links to the page:
 * `{ [subarea id]: { title, pins: [x, y, z][], creatures: string[] } }`.
 *
 * Pins are where the wiki points, often an entrance rather than the place itself; the evaluation
 * decides how far to trust them.
 *
 * Usage: `bun run scripts/wiki.ts`
 */
import mapdata from '@tibia100/data/tibia-client/mapdata'
import bestiary from '@tibia100/data/tibia-wiki/bestiary'
import bosstiary from '@tibia100/data/tibia-wiki/bosstiary'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const API = 'https://tibia.fandom.com/api.php'
const UA = 'tibia100-catalog-builder'
const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'subarea-pins.json')

type Sub = { id: number; name: string; alias?: string; area: number }
const subs = mapdata.subarea as Sub[]
const areaName = new Map((mapdata.area as { id: number; name: string }[]).map((a) => [a.id, a.name]))

/** "{{Mapper Coords|125.63|125.182|7|...}}" → [32063, 32182, 7]. */
export function mapperCoords(text: string): [number, number, number][] {
  const out: [number, number, number][] = []
  for (const m of text.matchAll(/\{\{\s*Mapper Coords\s*\|\s*(\d+)\.(\d+)\s*\|\s*(\d+)\.(\d+)\s*\|\s*(\d+)/gi)) {
    out.push([Number(m[1]) * 256 + Number(m[2]), Number(m[3]) * 256 + Number(m[4]), Number(m[5])])
  }
  return out
}

function candidates(s: Sub): string[] {
  const names = [s.name, s.alias].filter((n): n is string => !!n)
  const area = areaName.get(s.area)
  const out = new Set<string>()
  for (const n of names) {
    out.add(n)
    if (area && n.startsWith(`${area} `)) out.add(n.slice(area.length + 1))
  }
  return [...out].filter((t) => t.length > 3)
}

type Page = { title: string; text: string }

/** Pages by requested title (after normalisation and redirects); missing titles are absent. */
async function pages(titles: string[]): Promise<Map<string, Page>> {
  const out = new Map<string, Page>()
  for (let k = 0; k < titles.length; k += 50) {
    const batch = titles.slice(k, k + 50)
    const url = `${API}?action=query&prop=revisions&rvprop=content&rvslots=main&redirects=1&format=json&titles=${encodeURIComponent(batch.join('|'))}`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`wiki: HTTP ${res.status}`)
    const q = ((await res.json()) as { query: WikiQuery }).query
    const hop = new Map<string, string>()
    for (const n of q.normalized ?? []) hop.set(n.from, n.to)
    for (const r of q.redirects ?? []) hop.set(r.from, r.to)
    const byTitle = new Map<string, Page>()
    for (const p of Object.values(q.pages)) {
      const text = p.revisions?.[0]?.slots.main['*']
      if (text) byTitle.set(p.title, { title: p.title, text })
    }
    for (const t of batch) {
      let at = t
      for (let i = 0; i < 3 && hop.has(at); i++) at = hop.get(at)!
      const p = byTitle.get(at)
      if (p) out.set(t, p)
    }
    await Bun.sleep(300)
  }
  return out
}
type WikiQuery = {
  normalized?: { from: string; to: string }[]
  redirects?: { from: string; to: string }[]
  pages: Record<string, { title: string; revisions?: { slots: { main: { '*': string } } }[] }>
}

/** Creature names in a page's `{{CreatureList|…}}` templates. */
export function creatureList(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\{\{\s*CreatureList\s*\|([^}]*)\}\}/gi)) {
    for (const part of m[1]!.split('|')) {
      const name = part.trim()
      if (name && !name.includes('=')) out.push(name)
    }
  }
  return out
}

/** `[[Target]]` / `[[Target|text]]` link targets in wikitext. */
export function linkTargets(text: string): string[] {
  return [...text.matchAll(/\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]/g)].map((m) => m[1]!.trim())
}

/** Each title's canonical page title (after normalisation and redirects). */
async function canonical(titles: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (let k = 0; k < titles.length; k += 50) {
    const batch = titles.slice(k, k + 50)
    const url = `${API}?action=query&redirects=1&format=json&titles=${encodeURIComponent(batch.join('|'))}`
    const res = await fetch(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) throw new Error(`wiki: HTTP ${res.status}`)
    const q = ((await res.json()) as { query: WikiQuery }).query
    const hop = new Map<string, string>()
    for (const n of q.normalized ?? []) hop.set(n.from, n.to)
    for (const r of q.redirects ?? []) hop.set(r.from, r.to)
    for (const t of batch) {
      let at = t
      for (let i = 0; i < 3 && hop.has(at); i++) at = hop.get(at)!
      out.set(t, at)
    }
    await Bun.sleep(300)
  }
  return out
}

export type WikiSubarea = { title: string; pins: [number, number, number][]; creatures: string[] }

if (import.meta.main) {
  const wanted = new Map(subs.map((s) => [s.id, candidates(s)]))
  const found = await pages([...new Set([...wanted.values()].flat())])

  // Creatures by the pages their wiki `location` links to (canonical titles).
  const located = [...bestiary, ...bosstiary].map((c) => ({ name: c.name, links: linkTargets(c.location ?? '') }))
  const canon = await canonical([...new Set(located.flatMap((c) => c.links))])
  const livesAt = new Map<string, Set<string>>()
  for (const c of located) {
    for (const l of c.links) {
      const t = canon.get(l) ?? l
      ;(livesAt.get(t) ?? livesAt.set(t, new Set()).get(t)!).add(c.name)
    }
  }

  const out: Record<number, WikiSubarea> = {}
  for (const [id, titles] of wanted) {
    for (const t of titles) {
      const p = found.get(t)
      // Disambiguation and list pages ("Towns", "Villages") don't place anything.
      if (!p || /\{\{\s*disambig/i.test(p.text) || !/\{\{\s*Infobox/i.test(p.text)) continue
      const location = p.text.match(/^\s*\|\s*location\s*=(.*)$/m)?.[1] ?? ''
      const pins = mapperCoords(location).length ? mapperCoords(location) : mapperCoords(p.text).slice(0, 1)
      const creatures = [...new Set([...creatureList(p.text), ...(livesAt.get(p.title) ?? [])])].sort()
      if (pins.length || creatures.length) {
        out[id] = { title: p.title, pins, creatures }
        break
      }
    }
  }
  writeFileSync(OUT, JSON.stringify(out))
  const v = Object.values(out)
  console.log(
    `${v.length} of ${subs.length} subareas have a wiki page: ${v.filter((x) => x.pins.length).length} with pins, ` +
      `${v.filter((x) => x.creatures.length).length} with creatures → ${OUT}`,
  )
}
