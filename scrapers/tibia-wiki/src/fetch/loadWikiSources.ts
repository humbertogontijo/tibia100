import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { WikiCatalogSourceSlices } from '../buildCatalog'
import { splitExpandedCreatures } from '../splitCreatures'
import type { BestiaryCatalogEntry, BosstiaryCatalogEntry } from '../types'
import { fetchTibiaWikiRawSources, type TibiaWikiRawSources } from './tibiaWikiApi'

function dedupeBySlug<T extends { slug: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of rows) {
    if (seen.has(row.slug)) continue
    seen.add(row.slug)
    out.push(row)
  }
  return out
}

function splitCreatureCatalogRows(creatures: unknown): {
  bestiary: BestiaryCatalogEntry[]
  bosstiary: BosstiaryCatalogEntry[]
} {
  const { bestiary, bosstiary } = splitExpandedCreatures(creatures)
  return {
    bestiary: dedupeBySlug(bestiary).sort((a, b) => a.name.localeCompare(b.name)),
    bosstiary: dedupeBySlug(bosstiary).sort((a, b) => a.name.localeCompare(b.name)),
  }
}

function toCatalogSlices(raw: TibiaWikiRawSources): WikiCatalogSourceSlices {
  const { bestiary, bosstiary } = splitCreatureCatalogRows(raw.creatures)
  return {
    achievements: raw.achievements,
    outfits: raw.outfits,
    mounts: raw.mounts,
    quests: raw.quests,
    items: raw.items,
    updates: raw.updates,
    bestiary,
    bosstiary,
  }
}

async function readJsonFile(path: string): Promise<unknown> {
  const text = await readFile(path, 'utf8')
  return JSON.parse(text) as unknown
}

async function loadFromDataDir(dataDir: string): Promise<WikiCatalogSourceSlices> {
  console.log(`[tibia-wiki] loading JSON from ${dataDir}`)
  const [achievements, outfits, mounts, quests, items, creatures, updates] = await Promise.all([
    readJsonFile(join(dataDir, 'achievements.json')),
    readJsonFile(join(dataDir, 'outfits.json')),
    readJsonFile(join(dataDir, 'mounts.json')),
    readJsonFile(join(dataDir, 'quests.json')),
    readJsonFile(join(dataDir, 'items.json')),
    readJsonFile(join(dataDir, 'creatures.json')),
    readJsonFile(join(dataDir, 'updates.json')),
  ])
  return toCatalogSlices({ achievements, outfits, mounts, quests, items, creatures, updates })
}

/** Fetch TibiaWiki expand JSON or read equivalent `*.json` files from `TIBIA_WIKI_DATA_DIR`. */
export async function loadWikiCatalogSources(): Promise<WikiCatalogSourceSlices> {
  const dataDir = process.env.TIBIA_WIKI_DATA_DIR?.trim()
  if (dataDir) {
    return loadFromDataDir(dataDir)
  }
  return toCatalogSlices(await fetchTibiaWikiRawSources())
}
