/**
 * One-shot cleanup of facts written by the caption-based parsers (Nov 2026 onward), which leaked
 * pagination footers, whole-table strings and the bestiary "Step" column into the lists.
 *
 * Also stores achievement titles (`achievement_names`, the schema 3 form) on facts
 * that only have ids, from the wiki catalog, so every fact resolves achievements the same way on
 * read. Only when every id maps to a title; the schema is left alone, since such facts still lack
 * `details` (that takes `refill`).
 *
 * Recoverable lists are re-keyed to canonical form (see `canon.ts`). Lists that cannot be
 * recovered (bestiary/bosstiary captured as step numbers, outfit/mount lists cut at page 1) are
 * emptied and recorded in `unknown_metrics`, so stats exclude those auctions from that metric's
 * population instead of treating them as "has none".
 *
 * Empty-state rows older parsers stored as entries (`nobosstiaryentries` …) are dropped.
 *
 * Idempotent: running it on clean facts is a no-op.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import {
  achievementNameById,
  creatureKey,
  isJunkEntry,
  isPlaceholderEntry,
  normalizeSex,
  normalizeVocation,
  questKey,
  resolveAchievementId,
} from './canon.ts'
import { canonicalizeCreatureKey, canonicalizeCreatureKeys } from './creatureResolve.ts'
import type { AuctionDetails, AuctionFact } from './models.ts'
import { rowToAuctionFact } from './models.ts'
import { FACTS_DIR } from './paths.ts'

/** Outfit/mount pages hold 30 entries; a broken-parser list of exactly that size was truncated. */
const PAGE_SIZE = 30

const sortedUnique = (xs: Iterable<string>) => [...new Set(xs)].sort()

function isStepOnlyList(list: string[]): boolean {
  return list.length > 0 && list.every((s) => isJunkEntry(s) || /^\d$/.test(s))
}

export type RepairReport = {
  facts: number
  changed: number
  unmatchedAchievements: Map<string, number>
  unknownByMetric: Record<string, number>
  /** Facts that got `achievement_names` from their ids. */
  achievementNamesAdded: number
  /** Facts left with ids only because some id isn't in the catalog. */
  achievementNamesUnmapped: number
}

export function repairFact(fact: AuctionFact, report: RepairReport): AuctionFact {
  const unknown = new Set(fact.unknown_metrics ?? [])
  const brokenParser =
    fact.achievement_ids.some(isJunkEntry) ||
    fact.quest_keys.some(isJunkEntry) ||
    isStepOnlyList(fact.bestiary_slugs) ||
    isStepOnlyList(fact.bosstiary_slugs)

  const achievements: string[] = []
  for (const raw of fact.achievement_ids) {
    if (isJunkEntry(raw)) continue
    const id = resolveAchievementId(raw)
    if (id) achievements.push(id)
    else report.unmatchedAchievements.set(raw, (report.unmatchedAchievements.get(raw) ?? 0) + 1)
  }

  const creatures = (list: string[], metric: 'bestiary' | 'bosstiary'): string[] => {
    if (isStepOnlyList(list)) {
      unknown.add(metric)
      return []
    }
    return canonicalizeCreatureKeys(
      metric,
      list.filter((s) => !isJunkEntry(s) && !isPlaceholderEntry(s)).map(creatureKey).filter(Boolean),
    )
  }

  const rekeyDetails = (details: AuctionDetails | undefined): AuctionDetails | undefined => {
    if (!details) return details
    const bestiary: AuctionDetails['bestiary'] = {}
    for (const [key, value] of Object.entries(details.bestiary)) {
      bestiary[canonicalizeCreatureKey('bestiary', key)] = value
    }
    const bosstiary: AuctionDetails['bosstiary'] = {}
    for (const [key, value] of Object.entries(details.bosstiary)) {
      bosstiary[canonicalizeCreatureKey('bosstiary', key)] = value
    }
    return { ...details, bestiary, bosstiary }
  }

  const truncated = (list: string[], metric: string): string[] => {
    if (brokenParser && list.length >= PAGE_SIZE) {
      unknown.add(metric)
      return []
    }
    return list
  }

  const next: AuctionFact = {
    ...fact,
    vocation: normalizeVocation(fact.vocation),
    sex: normalizeSex(fact.sex),
    achievement_ids: sortedUnique(achievements),
    bestiary_slugs: creatures(fact.bestiary_slugs, 'bestiary'),
    bosstiary_slugs: creatures(fact.bosstiary_slugs, 'bosstiary'),
    quest_keys: sortedUnique(
      fact.quest_keys
        .filter((q) => !isJunkEntry(q) && !isPlaceholderEntry(q))
        .map(questKey)
        .filter(Boolean),
    ),
    outfit_slugs: truncated(fact.outfit_slugs, 'outfit'),
    mount_ids: truncated(fact.mount_ids, 'mount'),
    ...(fact.details ? { details: rekeyDetails(fact.details) } : {}),
  }
  if (!next.achievement_names && next.achievement_ids.length) {
    const byId = achievementNameById()
    const names = next.achievement_ids.map((id) => byId.get(id))
    if (names.every((n) => n !== undefined)) {
      next.achievement_names = [...new Set(names as string[])].sort()
      report.achievementNamesAdded += 1
    } else {
      report.achievementNamesUnmapped += 1
    }
  }
  if (unknown.size) next.unknown_metrics = [...unknown].sort()
  else delete next.unknown_metrics
  for (const m of unknown) report.unknownByMetric[m] = (report.unknownByMetric[m] ?? 0) + 1
  return next
}

export function repairAllFacts(options: { dryRun?: boolean } = {}): RepairReport {
  const report: RepairReport = {
    facts: 0,
    changed: 0,
    unmatchedAchievements: new Map(),
    unknownByMetric: {},
    achievementNamesAdded: 0,
    achievementNamesUnmapped: 0,
  }
  if (!existsSync(FACTS_DIR)) return report
  for (const dir of readdirSync(FACTS_DIR).filter((d) => d.startsWith('date=')).sort()) {
    const path = `${FACTS_DIR}/${dir}/auctions.jsonl.gz`
    if (!existsSync(path)) continue
    const lines = gunzipSync(readFileSync(path)).toString('utf8').split('\n').filter(Boolean)
    let dirty = false
    const out: string[] = []
    for (const line of lines) {
      const before = rowToAuctionFact(JSON.parse(line) as Record<string, unknown>)
      const after = repairFact(before, report)
      report.facts += 1
      const encoded = JSON.stringify(after)
      if (encoded !== JSON.stringify(before)) {
        dirty = true
        report.changed += 1
      }
      out.push(encoded)
    }
    if (dirty && !options.dryRun) {
      writeFileSync(path, gzipSync(Buffer.from(`${out.join('\n')}\n`, 'utf8')))
    }
  }
  return report
}
