/**
 * Build the web app's static data bundle from auction facts + the TibiaWiki catalog.
 *
 *   <out>/catalog.json       every trackable thing, with readable names and bazaar holder counts
 *   <out>/auctions.parquet   every auction: its "who had it" table row and snapshot, newest first
 *   <out>/names.parquet      character name → row of its latest snapshot
 *   <out>/holders.parquet    who had each entry, read when one is opened
 *
 * Snapshots and holder sets reference catalog entries by **index** (bitsets), so they are only
 * valid for the catalog they were built with; the files carry the same `version`. The browser reads
 * a few byte ranges of them per lookup (`@tibia100/shared/parquetTable`).
 *
 * The stages, in order: the wiki's entries (`catalog.ts`), one pass over the auctions (`tally.ts`),
 * shares and the update digest (`shares.ts`), ids and events, then the files (`write.ts`). The
 * map's files are a separate stage (`world.ts`, `buildWorldData`).
 */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import gemModsWiki from '@tibia100/data/tibia-wiki/gemMods'
import titlesWiki from '@tibia100/data/tibia-wiki/titles'
import { HOLDER_LISTS, METRICS, type EntryBase as Base, type GemModEntry, type Metric, type SiteCatalog } from '@tibia100/shared/siteData'
import { addNotOnWiki } from '../notOnWiki.ts'
import { assignGameIds, charmCatalog, questCatalog } from '../gameIds.ts'
import { REPO_ROOT } from '@tibia100/tibia-bazaar/paths'
import { ECHO_WARDEN_RELEASE } from '../releases.ts'
import { indexCatalog, questLines, sortByName, trackedLists, versions, wikiEntries, type Tracked } from './catalog.ts'
import { quantiles } from './encode.ts'
import { scoreAverage, scoreTable } from './scores.ts'
import { siteEvents } from './events.ts'
import { siteMiniWorldChanges, siteWorldChanges } from './miniWorldChanges.ts'
import { siteRaids } from './raids.ts'
import { loadAuctions } from './facts.ts'
import { releaseDays, settleHolders, updateDigest } from './shares.ts'
import { tallyAuctions } from './tally.ts'
import { writeBundle } from './write.ts'
import { writeWorld } from './world.ts'

/** Busts browser caches of the Parquet files whenever entries *or* their holders change (titles,
 * Animus Masteries and Echo Wardens have holder lists too: `HOLDER_LISTS`). */
function bundleVersion(c: Tracked & Pick<SiteCatalog, 'title'>, total: number, window: { from: string | null; to: string | null }) {
  return createHash('sha256')
    .update(JSON.stringify(Object.values(trackedLists(c)).map((l) => l.map((e) => [e.key, e.holders]))))
    .update(JSON.stringify(HOLDER_LISTS))
    .update(JSON.stringify(c.title.map((e) => [e.key, e.holders])))
    .update(JSON.stringify(c.bestiary.map((e) => [e.animus, e.echo])))
    .update(JSON.stringify([total, window.from, window.to]))
    .digest('hex')
    .slice(0, 12)
}

/** The most common `[key, count]` pairs, as an object. */
const top = <K extends string | number>(counts: Map<K, number>, n = 15) =>
  Object.fromEntries([...counts].sort((a, b) => b[1] - a[1]).slice(0, n))

/** The map's files (the `world` stage, see `lock.ts`). */
export function buildWorldData(options: { outDir?: string } = {}) {
  const outDir = options.outDir ?? join(REPO_ROOT, 'apps', 'web', 'public', 'data')
  writeWorld(outDir)
  return { outDir }
}

/** The catalog and the bazaar's Parquet files (the `bazaar` stage, see `lock.ts`). */
export async function buildSiteData(options: { outDir?: string } = {}) {
  const outDir = options.outDir ?? join(REPO_ROOT, 'apps', 'web', 'public', 'data')

  // ---- catalog entries from the wiki, quest lines from the bazaar --------------------------
  const v = versions()
  const entries = wikiEntries(v)
  const facts = await loadAuctions()
  const { quest, questProof } = questLines(facts, v)
  const c = { ...entries, quest }
  sortByName(c)
  const lists = trackedLists(c)
  const { achievement, bestiary, bosstiary, outfit, mount, title, storeOutfit, storeMount } = c

  // ---- holder counts, distributions, snapshots ----------------------------------------------
  const tally = tallyAuctions(facts, c, indexCatalog(c), questProof)
  const { releasedOn, undated } = releaseDays()
  settleHolders(c, tally, v.wikiVersion, releasedOn)
  const version = bundleVersion(c, tally.total, tally.window)
  const updates = updateDigest(c, v.wikiVersion, releasedOn)

  // ---- ids and events -----------------------------------------------------------------------
  // Before the ids, so they get their ids (and free flag) like the rest.
  addNotOnWiki({ outfit, mount, title, storeOutfit, storeMount })
  const freeMissing = assignGameIds({ achievement, bestiary, bosstiary, quest, outfit, mount, title, storeOutfit, storeMount })
  for (const [section, keys] of Object.entries(freeMissing))
    if (keys?.length) console.log(`kept/freeAccount.ts: ${keys.length} ${section} not in the catalog: ${keys.slice(0, 12).join(', ')}`)
  const { questLine, subquest } = questCatalog(quest)
  const event = siteEvents(c)
  const mwc = siteMiniWorldChanges(c)
  const wc = siteWorldChanges(c)
  const raid = siteRaids({ ...c, event })

  const { total } = tally
  const catalog: Omit<SiteCatalog, 'files'> = {
    version,
    updates,
    generatedAt: new Date().toISOString(),
    window: tally.window,
    characters: total,
    auctions: { total },
    population: tally.population,
    distribution: Object.fromEntries(METRICS.map((m) => [m, quantiles(tally.counts[m])])) as Record<Metric, number[]>,
    pointsDistribution: quantiles(tally.pointCounts),
    scoreAverage: scoreAverage({ achievement, bestiary, bosstiary, outfit, mount, quest, title }, tally.scoreRows),
    title,
    titlePopulation: tally.title.population,
    animusPopulation: tally.animus.population,
    echoPopulation: tally.echo.population,
    echoSince: ECHO_WARDEN_RELEASE,
    worlds: [...tally.worlds].sort(),
    achievement,
    bestiary,
    bosstiary,
    quest,
    outfit,
    mount,
    storeOutfit,
    storeMount,
    questLine,
    subquest,
    charm: charmCatalog(),
    gemMod: gemModsWiki.map((m) => ({ key: m.slug, name: m.name, kind: m.kind as GemModEntry['kind'], voc: m.vocation, grades: m.grades })),
    event,
    mwc,
    wc,
    raid,
  }

  // ---- write --------------------------------------------------------------------------------
  const files = writeBundle(outDir, {
    catalog,
    lists: { ...lists, title, animus: bestiary, echo: bestiary },
    latestByName: tally.latestByName,
    byAuctionId: tally.byAuctionId,
    holders: tally.holders,
    scores: scoreTable({ achievement, bestiary, bosstiary, outfit, mount, quest, title }, tally.scoreRows),
  })

  return {
    outDir,
    version,
    characters: total,
    names: tally.latestByName.size,
    auctions: tally.byAuctionId.size,
    population: tally.population,
    entries: Object.fromEntries(METRICS.map((m) => [m, lists[m].length])) as Record<Metric, number>,
    catalogKB: Math.round(JSON.stringify(catalog).length / 1024),
    /** QUEST_PROOFS the bazaar contradicts (a holder of the achievement without the quest line):
     * re-check those on the wiki. Empty when every proof holds. */
    questProofExceptions: Object.fromEntries(
      [...questProof]
        .filter(([, p]) => p.finished < p.holders)
        .map(([a, p]) => [a, `${p.holders - p.finished} of ${p.holders} holders lack ${p.quest}`]),
    ),
    /** Entries counted among the characters captured since their release, per metric. */
    released: {
      ...Object.fromEntries(METRICS.map((m) => [m, lists[m].filter((e) => e.pop != null).length])),
      title: title.filter((t) => t.pop != null).length,
      animus: bestiary.filter((e) => e.animusPop != null).length,
      echo: bestiary.filter((e) => e.echoPop != null).length,
    },
    /** Auctions listed since {@link ECHO_WARDEN_RELEASE} with the Echo Warden column, and the
     * earliest auction (any listing day) showing a kill. */
    echoPopulation: tally.echo.population,
    echoFirstKill: tally.echo.firstKill,
    /** Wiki versions the update pages don't list (→ how many entries): those entries count every
     * character. Run `bun run wiki:build`, or check the version on the wiki. */
    undatedVersions: top(undated),
    /** Tracked entries whose wiki row has no `implemented` (quest lines: none, or no wiki page), per
     * category. They are dated by their id neighbour where they have an id, else count every character:
     * add the version on TibiaWiki. */
    noImplemented: Object.fromEntries(
      [...Object.entries(lists), ['title', title] as const]
        .map(([m, list]) => [m, (list as Base[]).filter((e, i) => (m === 'title' ? !titlesWiki[i]?.implemented : v.noImplemented.has(e))).map((e) => e.name)] as const)
        .filter(([, names]) => names.length),
    ),
    /** Ids seen on auctions → how many, for ids no wiki entry has (check them on an auction page). */
    unmatched: {
      outfitLooks: top(tally.unmatched.looks),
      mountIds: top(tally.unmatched.mounts),
      titles: top(tally.unmatched.titles),
    },
    filesKB: Object.fromEntries(Object.entries(files).map(([f, i]) => [f, Math.round(i.bytes / 1024)])),
  }
}
