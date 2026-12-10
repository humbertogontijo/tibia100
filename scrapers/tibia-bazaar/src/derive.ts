/**
 * An auction's derived fields (`derived/<day>.parquet`, one row per auction of `auctions/<day>.parquet`):
 * what the site build reads, worked out from the scraped fields with the current wiki catalog and
 * mapping code. The scraped file is never rewritten by a mapping change.
 *
 * Each derived file records the {@link derivedVersion} it was made with and a hash of the scraped
 * file it was made from (Parquet key-value metadata), so a new wiki catalog, a mapping fix or a new
 * scrape re-derives it (`ensureDerived`).
 *
 * Lists are stored as one space-separated string (every key here is free of spaces): a reader gets
 * a string per auction instead of thousands of list items, which is what keeps a full read fast.
 * - `achievement_ids`, `quest_keys`, `bestiary_keys`, `bosstiary_keys`, `outfit_slugs`, `mount_ids`:
 *   keys, space-separated.
 * - `bestiary_progress`: the creatures the page lists progress for, keys space-separated, with one
 *   character per creature, in the same order, in `bestiary_steps` (step `0`–`9`, `-` when the page's
 *   value isn't a whole number), `bestiary_mastery` (`0`/`1`) and `bestiary_echo` (`0`/`1`; null when
 *   the page has no Echo Warden column). All null when the auction has no bestiary details.
 * - `bosstiary_progress` / `bosstiary_steps`: the same for bosses.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { achievementIdsFromNames, normalizeSex, normalizeVocation } from './canon.ts'
import { canonicalizeCreatureKey, resolveBestiaryProgress, resolveBosstiaryProgress } from './creatureResolve.ts'
import type { AuctionFact, BestiaryRow, BosstiaryRow } from './models.ts'
import { rowToAuctionFact } from './models.ts'
import { REPO_ROOT } from './paths.ts'

export type Derived = {
  /** Normalized (`Elite Knight`). */
  vocation: string
  sex: 'male' | 'female'
  /** Day the auction was listed (`details.auction_start`), else its end date. */
  day: string
  achievement_ids: string
  /** Achievement titles on the page the wiki catalog doesn't know yet. */
  achievement_unknown: string[]
  quest_keys: string
  /** As scraped (`lookType:addons`, client mount ids): here so the site reads strings only. */
  outfit_slugs: string
  mount_ids: string
  bestiary_keys: string
  bestiary_progress: string | null
  bestiary_steps: string | null
  bestiary_mastery: string | null
  bestiary_echo: string | null
  bosstiary_keys: string
  bosstiary_progress: string | null
  bosstiary_steps: string | null
  /** `details.titles` as listed; null when the auction has none recorded. */
  titles: string[] | null
}

/** Columns of a derived file: the auction id, then each {@link Derived} field. */
export const DERIVED_COLUMNS = {
  auction_id: 'INTEGER',
  vocation: 'VARCHAR',
  sex: 'VARCHAR',
  day: 'VARCHAR',
  achievement_ids: 'VARCHAR',
  achievement_unknown: 'VARCHAR[]',
  quest_keys: 'VARCHAR',
  outfit_slugs: 'VARCHAR',
  mount_ids: 'VARCHAR',
  bestiary_keys: 'VARCHAR',
  bestiary_progress: 'VARCHAR',
  bestiary_steps: 'VARCHAR',
  bestiary_mastery: 'VARCHAR',
  bestiary_echo: 'VARCHAR',
  bosstiary_keys: 'VARCHAR',
  bosstiary_progress: 'VARCHAR',
  bosstiary_steps: 'VARCHAR',
  titles: 'VARCHAR[]',
} as const satisfies Record<'auction_id' | keyof Derived, string>

/** What the derivation depends on: the catalog it maps with and the code that maps. */
const DERIVED_INPUTS = [
  'data/tibia-wiki/v1/achievements.ts',
  'data/tibia-wiki/v1/bestiary.ts',
  'data/tibia-wiki/v1/bosstiary.ts',
  'packages/shared/src/creatureSlug.ts',
  'scrapers/tibia-bazaar/src/canon.ts',
  'scrapers/tibia-bazaar/src/creatureResolve.ts',
  'scrapers/tibia-bazaar/src/derive.ts',
  'scrapers/tibia-bazaar/src/models.ts',
]

let version: string | null = null

/** Hash of {@link DERIVED_INPUTS}' contents: a file derived with another version is stale. */
export function derivedVersion(): string {
  if (version) return version
  const h = createHash('sha1')
  for (const f of DERIVED_INPUTS) h.update(f).update('\0').update(readFileSync(join(REPO_ROOT, f))).update('\0')
  version = h.digest('hex').slice(0, 16)
  return version
}

/** Keys as one space-separated string; a key with a space in it would split wrong on read. */
function joinKeys(keys: readonly string[]): string {
  for (const k of keys) if (/\s/.test(k)) throw new Error(`[derive] key with whitespace: ${JSON.stringify(k)}`)
  return keys.join(' ')
}

/** A step as one character: `0`–`9`, or `-` for a value that isn't a whole number (never counted). */
function stepChar(step: unknown): string {
  if (!Number.isInteger(step)) return '-'
  if ((step as number) < 0 || (step as number) > 9) throw new Error(`[derive] step out of range: ${step}`)
  return String(step)
}

/** Progress entries (`[key, [step, kills, mastery?, echo?]]`) as the parallel `derived` strings. */
function progressColumns(entries: [string, readonly number[]][] | null) {
  if (!entries) return { keys: null, steps: null, mastery: null, echo: null }
  const hasEcho = entries.some(([, v]) => v.length > 3)
  return {
    keys: joinKeys(entries.map(([k]) => k)),
    steps: entries.map(([, v]) => stepChar(v[0])).join(''),
    mastery: entries.map(([, v]) => (v[2] ? '1' : '0')).join(''),
    echo: hasEcho ? entries.map(([, v]) => (v[3] ? '1' : '0')).join('') : null,
  }
}

/**
 * Creature progress from a fact's details, keyed by catalog key: the page's rows matched to the
 * catalog (schema 5), or the keys stored at scrape time made canonical (older facts). Older facts
 * keep their stored order and any duplicate key, as the site build always read them.
 */
function creatureProgress(f: AuctionFact) {
  const bestiaryRec = f.details?.bestiary
  const bosstiaryRec = f.details?.bosstiary
  const bestiary: [string, readonly number[]][] | null = !bestiaryRec
    ? null
    : Array.isArray(bestiaryRec)
      ? Object.entries(
          resolveBestiaryProgress(
            (bestiaryRec as BestiaryRow[]).map(([name, step, kills, mastery, echo]) => ({ name, step, kills, mastery, echo })),
          ),
        )
      : Object.entries(bestiaryRec).map(([k, v]) => [canonicalizeCreatureKey('bestiary', k), v])
  const bosstiary: [string, readonly number[]][] | null = !bosstiaryRec
    ? null
    : Array.isArray(bosstiaryRec)
      ? Object.entries(
          resolveBosstiaryProgress((bosstiaryRec as BosstiaryRow[]).map(([name, step, kills]) => ({ name, step, kills }))),
        )
      : Object.entries(bosstiaryRec).map(([k, v]) => [canonicalizeCreatureKey('bosstiary', k), v])
  return { bestiary, bosstiary }
}

/**
 * The creatures an auction lists, as catalog keys. Older facts: their stored list made canonical.
 * Schema 5 facts store names, so their keys are the matched rows' (the list is the rows' names),
 * unless the page came back empty and an earlier fetch's list was kept (`keepEarlierLists`).
 */
function creatureKeys(
  metric: 'bestiary' | 'bosstiary',
  f: AuctionFact,
  progress: [string, readonly number[]][] | null,
): string[] {
  const rows = f.details?.[metric]
  if (Array.isArray(rows) && progress && (rows.length > 0 || f[`${metric}_slugs`].length === 0)) {
    return progress.map(([k]) => k)
  }
  return f[`${metric}_slugs`].map((k) => canonicalizeCreatureKey(metric, k))
}

/** The derived fields of a stored row (one row of its day's derived file). */
export function deriveRow(row: Record<string, unknown>): Derived {
  const f = rowToAuctionFact(row)
  const { bestiary, bosstiary } = creatureProgress(f)
  const b = progressColumns(bestiary)
  const x = progressColumns(bosstiary)
  return {
    vocation: normalizeVocation(f.vocation),
    sex: normalizeSex(f.sex),
    day: f.details?.auction_start?.slice(0, 10) || f.auction_end_date,
    achievement_ids: joinKeys(f.achievement_ids),
    achievement_unknown: f.achievement_names?.length ? achievementIdsFromNames(f.achievement_names).unknown : [],
    quest_keys: joinKeys(f.quest_keys),
    outfit_slugs: joinKeys(f.outfit_slugs),
    mount_ids: joinKeys(f.mount_ids),
    bestiary_keys: joinKeys(creatureKeys('bestiary', f, bestiary)),
    bestiary_progress: b.keys,
    bestiary_steps: b.steps,
    bestiary_mastery: b.mastery,
    bestiary_echo: b.echo,
    bosstiary_keys: joinKeys(creatureKeys('bosstiary', f, bosstiary)),
    bosstiary_progress: x.keys,
    bosstiary_steps: x.steps,
    titles: f.details?.titles ?? null,
  }
}
