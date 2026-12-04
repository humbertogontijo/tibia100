/**
 * Bestiary/bosstiary entry key → static.tibia.com image path (relative to
 * `https://static.tibia.com/images/`), from TibiaData v5's creature and boostable-boss lists.
 *
 * Tibia's image names don't always follow the creature name ("Acolyte of the Cult" →
 * `library/cultacolyte.gif`), and the creature list uses plural names, so we match each list item
 * to a wiki entry by race, then by singularized name. The result is committed
 * (`data/wiki/creature-images.json`) so site builds stay offline.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import bestiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bestiary.ts'
import bosstiaryWiki from '../../../scrapers/tibia-wiki/generated/v1/bosstiary.ts'
import { creatureKey } from './canon.ts'
import { DATA_DIR } from './paths.ts'

export const CREATURE_IMAGES_PATH = join(DATA_DIR, 'wiki', 'creature-images.json')
const API = 'https://api.tibiadata.com/v5'
const STATIC = 'https://static.tibia.com/images/'

type CreatureItem = { name: string; race: string; image_url: string }
type BossItem = { name: string; image_url: string }

const IRREGULAR: Record<string, string> = {
  men: 'man',
  women: 'woman',
  children: 'child',
  mice: 'mouse',
  feet: 'foot',
  teeth: 'tooth',
  geese: 'goose',
  dwarves: 'dwarf',
  elves: 'elf',
  wolves: 'wolf',
  thieves: 'thief',
  lice: 'louse',
  oxen: 'ox',
}

function singulars(word: string): string[] {
  const w = word.toLowerCase()
  const out = new Set<string>([w])
  if (IRREGULAR[w]) out.add(IRREGULAR[w]!)
  if (w.endsWith('teeth')) out.add(`${w.slice(0, -5)}tooth`)
  if (w.endsWith('men')) out.add(`${w.slice(0, -3)}man`)
  if (w.endsWith('ies')) out.add(`${w.slice(0, -3)}y`)
  if (w.endsWith('ves')) out.add(`${w.slice(0, -3)}f`).add(`${w.slice(0, -3)}fe`)
  if (w.endsWith('es')) out.add(w.slice(0, -2))
  if (w.endsWith('s')) out.add(w.slice(0, -1))
  return [...out]
}

/** Keys a plural list name could stand for: each word singularized in turn, plus the whole name. */
function candidateKeys(name: string): string[] {
  const words = name.split(/\s+/)
  const out = new Set<string>([creatureKey(name)])
  words.forEach((word, i) => {
    for (const s of singulars(word)) out.add(creatureKey([...words.slice(0, i), s, ...words.slice(i + 1)].join(' ')))
  })
  return [...out]
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API}/${path}`, { headers: { 'user-agent': 'tibia-true-face-site-builder' } })
  if (!res.ok) throw new Error(`TibiaData ${path}: HTTP ${res.status}`)
  return (await res.json()) as T
}

export async function updateCreatureImages(): Promise<{ matched: number; total: number; unmatched: string[] }> {
  const creatures = (
    await getJson<{ creatures: { creature_list: CreatureItem[] } }>('creatures')
  ).creatures.creature_list
  const bosses = (
    await getJson<{ boostable_bosses: { boostable_boss_list: BossItem[] } }>('boostablebosses')
  ).boostable_bosses.boostable_boss_list

  const wanted = new Set([...bestiaryWiki, ...bosstiaryWiki].map((c) => creatureKey(c.name)))
  const images: Record<string, string> = {}
  const unmatched: string[] = []
  const add = (keys: string[], path: string, label: string) => {
    const hit = keys.find((k) => wanted.has(k) && !images[k])
    if (hit) images[hit] = path
    else unmatched.push(label)
  }
  // Creature images live under library/<race>.gif (the list's boosted entry points at a header
  // banner instead, so build the library path from the race).
  for (const c of creatures) add([creatureKey(c.race), ...candidateKeys(c.name)], `library/${c.race}.gif`, c.name)
  for (const b of bosses) {
    if (!b.image_url.startsWith(STATIC)) continue
    add([creatureKey(b.name)], b.image_url.slice(STATIC.length), b.name)
  }

  const sorted = Object.fromEntries(Object.entries(images).sort(([a], [b]) => a.localeCompare(b)))
  writeFileSync(CREATURE_IMAGES_PATH, `${JSON.stringify(sorted, null, 1)}\n`)
  return { matched: Object.keys(sorted).length, total: wanted.size, unmatched }
}
