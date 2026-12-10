/**
 * Character lookups: our Char Bazaar archive (`auctions.parquet`, `names.parquet`) and TibiaData
 * (live, best-effort).
 */
import { normalizeName, type BazaarSnapshot } from '@tibia100/shared/siteData'
import { checkedTable, warmBazaar } from './bazaarFiles'
import type { Catalog, Metric } from './catalog'
import { newCharacter, type Character, type Sex } from './characters'

export { normalizeName }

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

function decodeSnapshot(catalog: Catalog, s: BazaarSnapshot, auctionId: number): BazaarMatch {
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
  // The snapshot read follows the name's: have its footer on the way meanwhile.
  warmBazaar(catalog, ['auctions'])
  const names = await checkedTable(catalog, 'names')
  const hit = await names.lookup('name', key, ['row'], { wholeGroup: true })
  if (!hit) return null
  const auctions = await checkedTable(catalog, 'auctions')
  const values = await auctions.at(hit.values.row as number, ['auction_id', 'snapshot'])
  if (!values) return null
  return decodeSnapshot(catalog, JSON.parse(values.snapshot as string) as BazaarSnapshot, values.auction_id as number)
}

/** Full Char Bazaar archive snapshot for one auction id. */
export async function findAuction(catalog: Catalog, auctionId: number): Promise<BazaarMatch | null> {
  if (!Number.isInteger(auctionId) || auctionId <= 0) return null
  const auctions = await checkedTable(catalog, 'auctions')
  const hit = await auctions.lookup('auction_id', auctionId, ['snapshot'])
  if (!hit) return null
  return decodeSnapshot(catalog, JSON.parse(hit.values.snapshot as string) as BazaarSnapshot, auctionId)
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
