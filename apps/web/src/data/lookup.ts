/**
 * Character lookups: our Char Bazaar archive (static shards) and TibiaData (live, best-effort).
 */
import { assetUrl } from '../lib/paths'
import type { Catalog, Metric } from './catalog'
import type { Sex } from './characters'

const SHARD_COUNT = 256

export function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Must match `nameShard` in packages/bazaar-data/src/site.ts. */
function nameShard(name: string): string {
  let h = 0x811c9dc5
  for (const ch of normalizeName(name)) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return (h % SHARD_COUNT).toString(16).padStart(2, '0')
}

type RawSnapshot = {
  n: string
  w: string
  v: string
  l: number
  s: 'm' | 'f'
  d: string
  a?: string
  b?: string
  x?: string
  q?: string
  m?: string
  o?: string
  /** Bestiary / bosstiary steps, one char per index (`.` none). */
  bs?: string
  xs?: string
  u?: Metric[]
}

export type BazaarMatch = {
  name: string
  world: string
  vocation: string
  level: number
  sex: Sex
  auctionDate: string
  achievement: string[]
  bestiary: string[]
  bosstiary: string[]
  quest: string[]
  mount: string[]
  outfit: Record<string, number>
  /** Steps per bestiary / bosstiary key, when the auction recorded them. */
  steps: { bestiary: Record<string, number>; bosstiary: Record<string, number> }
  unknown: Metric[]
}

function decodeBits<T extends { key: string }>(b64: string | undefined, entries: T[]): string[] {
  if (!b64) return []
  const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'))
  const out: string[] = []
  for (let i = 0; i < entries.length; i++) {
    const byte = bin.charCodeAt(i >> 3)
    if (byte & (1 << (i & 7))) out.push(entries[i]!.key)
  }
  return out
}

export async function findInBazaar(catalog: Catalog, name: string): Promise<BazaarMatch | null> {
  const key = normalizeName(name)
  if (!key) return null
  const res = await fetch(assetUrl(`data/bazaar/${nameShard(key)}.json?v=${catalog.version}`))
  if (!res.ok) throw new Error(`Archive lookup failed (HTTP ${res.status})`)
  const shard = (await res.json()) as { version: string; characters: Record<string, RawSnapshot> }
  const s = shard.characters[key]
  if (!s) return null
  if (shard.version !== catalog.version) throw new Error('Archive is updating — reload the page')
  const outfit: Record<string, number> = {}
  ;(s.o ?? '').split('').forEach((ch, i) => {
    if (ch !== '.' && catalog.outfit[i]) outfit[catalog.outfit[i]!.key] = Number(ch) & 3
  })
  const steps = (str: string | undefined, entries: { key: string }[]) => {
    const out: Record<string, number> = {}
    ;(str ?? '').split('').forEach((ch, i) => {
      if (ch !== '.' && entries[i]) out[entries[i]!.key] = Number(ch)
    })
    return out
  }
  return {
    name: s.n,
    world: s.w,
    vocation: s.v,
    level: s.l,
    sex: s.s === 'f' ? 'female' : 'male',
    auctionDate: s.d,
    achievement: decodeBits(s.a, catalog.achievement),
    bestiary: decodeBits(s.b, catalog.bestiary),
    bosstiary: decodeBits(s.x, catalog.bosstiary),
    quest: decodeBits(s.q, catalog.quest),
    mount: decodeBits(s.m, catalog.mount),
    outfit,
    steps: { bestiary: steps(s.bs, catalog.bestiary), bosstiary: steps(s.xs, catalog.bosstiary) },
    unknown: s.u ?? [],
  }
}

export type TibiaDataCharacter = {
  name: string
  world: string
  vocation: string
  level: number
  sex: Sex
  achievementPoints: number | null
}

/** Public profile from TibiaData (api.tibiadata.com). Throws on network/API failure; null when the name doesn't exist. */
export async function findOnTibia(name: string): Promise<TibiaDataCharacter | null> {
  const res = await fetch(`https://api.tibiadata.com/v5/character/${encodeURIComponent(name.trim())}`, {
    signal: AbortSignal.timeout(8000),
  })
  // v5 answers an unknown name with HTTP 404 + `information.status.error` 20001.
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`TibiaData HTTP ${res.status}`)
  const body = (await res.json()) as {
    character?: {
      character?: {
        name?: string
        world?: string
        vocation?: string
        level?: number
        sex?: string
        achievement_points?: number
      }
    }
  }
  const c = body.character?.character
  if (!c?.name) return null
  return {
    name: c.name,
    world: c.world ?? '',
    vocation: c.vocation ?? '',
    level: c.level ?? 0,
    sex: c.sex === 'female' ? 'female' : 'male',
    achievementPoints: c.achievement_points ?? null,
  }
}
