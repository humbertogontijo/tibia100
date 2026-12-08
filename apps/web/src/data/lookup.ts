/**
 * Character lookups: our Char Bazaar archive (static shards) and TibiaData (live, best-effort).
 */
import { assetUrl } from '../lib/paths'
import type { Catalog, Metric } from './catalog'
import { newCharacter, type Character, type Sex } from './characters'
import { t } from '../i18n'

const SHARD_COUNT = 256
const AUCTION_SHARD_COUNT = 4096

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

/** Must match `auctionShard` in packages/bazaar-data/src/site.ts. */
function auctionShard(auctionId: number): string {
  const n = AUCTION_SHARD_COUNT
  return (((auctionId % n) + n) % n).toString(16).padStart(3, '0')
}

type RawSnapshot = {
  i?: number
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
  t?: string
  am?: string
  /** Echo Wardens killed; only auctions whose page shows the column. */
  ew?: string
  u?: Metric[]
}

export type BazaarMatch = {
  auctionId: number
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
  /** Titles and Animus Masteries; null when the auction didn't record them. */
  title: string[] | null
  animus: string[] | null
  /** Echo Wardens killed; null when the auction didn't record them. */
  echo: string[] | null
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

function decodeSnapshot(catalog: Catalog, s: RawSnapshot, auctionId: number): BazaarMatch {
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
    auctionId,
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
    // Snapshots with steps come from auctions that kept every section: no bitset means none.
    title: s.t != null || s.bs != null ? decodeBits(s.t, catalog.title) : null,
    animus: s.am != null || s.bs != null ? decodeBits(s.am, catalog.bestiary) : null,
    echo: s.ew != null ? decodeBits(s.ew, catalog.bestiary) : null,
    unknown: s.u ?? [],
  }
}

export async function findInBazaar(catalog: Catalog, name: string): Promise<BazaarMatch | null> {
  const key = normalizeName(name)
  if (!key) return null
  const res = await fetch(assetUrl(`data/bazaar/${nameShard(key)}.json?v=${catalog.version}`))
  if (!res.ok) throw new Error(t('lookup.failed', { status: String(res.status) }))
  // Name → auction id of the character's latest snapshot, which `auctions/` holds.
  const shard = (await res.json()) as { version: string; characters: Record<string, number> }
  const auctionId = shard.characters[key]
  if (!auctionId) return null
  if (shard.version !== catalog.version) throw new Error(t('lookup.updating'))
  return findAuction(catalog, auctionId)
}

/** Full Char Bazaar archive snapshot for one auction id. */
export async function findAuction(catalog: Catalog, auctionId: number): Promise<BazaarMatch | null> {
  if (!Number.isInteger(auctionId) || auctionId <= 0) return null
  const res = await fetch(assetUrl(`data/auctions/${auctionShard(auctionId)}.json?v=${catalog.version}`))
  if (!res.ok) throw new Error(t('lookup.failed', { status: String(res.status) }))
  const shard = (await res.json()) as { version: string; auctions: Record<string, RawSnapshot> }
  if (shard.version !== catalog.version) throw new Error(t('lookup.updating'))
  const s = shard.auctions[String(auctionId)]
  if (!s) return null
  return decodeSnapshot(catalog, s, auctionId)
}

/** Turn an archive match into a Character suitable for the read-only snapshot page. */
export function characterFromBazaar(match: BazaarMatch): Character {
  const at = `${match.auctionDate}T12:00:00.000Z`
  return newCharacter({
    id: `snapshot:${match.auctionId || normalizeName(match.name)}`,
    name: match.name,
    world: match.world,
    vocation: match.vocation,
    level: match.level,
    sex: match.sex,
    // Manual source so the view doesn't claim this page was "forked from" itself.
    source: { kind: 'manual' },
    achievement: match.achievement,
    bestiary: match.bestiary,
    bosstiary: match.bosstiary,
    quest: match.quest,
    mount: match.mount,
    outfit: match.outfit,
    steps: match.steps,
    ...(match.title ? { title: match.title } : {}),
    ...(match.animus ? { animus: match.animus } : {}),
    ...(match.echo ? { echo: match.echo } : {}),
    createdAt: at,
    updatedAt: at,
  })
}

/**
 * Path to the read-only page of a Char Bazaar auction. It is also that character's share link: every
 * shared character link is `/snapshot/<kind>#<value>`: `/snapshot/auction#<id>` here,
 * `/snapshot/local#<packed>` for one saved in someone's browser.
 */
export function auctionPath(auctionId: number): string {
  return `/snapshot/auction#${auctionId}`
}

export type TibiaDataCharacter = {
  name: string
  world: string
  vocation: string
  level: number
  sex: Sex
  achievementPoints: number | null
  /** How many titles the character has unlocked (tibia.com shows the count, not which ones). */
  unlockedTitles: number | null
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
        unlocked_titles?: number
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
    unlockedTitles: typeof c.unlocked_titles === 'number' ? c.unlocked_titles : null,
  }
}
