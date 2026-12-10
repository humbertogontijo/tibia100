import { parseAuctionHeaderFromHtml } from './auction_header.ts'
import { toCetDateString, toIsoUtc } from './datetime.ts'
import { normalizeSex, normalizeVocation } from './canon.ts'
import {
  applyPagedSections,
  PAGED_SECTION_TYPES,
  parseDetailsHtml,
  type PagedSection,
  type ParsedDetails,
} from './details_html.ts'
import type { TibiaHttp } from './http_client.ts'
import { resolveBestiaryProgress } from './creatureResolve.ts'
import type { AuctionFact, BestiaryProgress, BestiaryRow } from './models.ts'
import { FACT_SCHEMA, utcIsoNow } from './models.ts'
import { auctionDetailUrl, NEWEST_AUCTIONS_URL, PAST_TRADES_URL, TIBIA_SITE_ROOT } from './urls.ts'

/** Highest auction id on the bazaar right now (current auctions sorted by start date, newest first). */
export async function fetchNewestAuctionId(http: TibiaHttp): Promise<number> {
  const html = await http.getText(NEWEST_AUCTIONS_URL, { referer: TIBIA_SITE_ROOT })
  let max = 0
  for (const m of html.matchAll(/auctionid=(\d+)/g)) max = Math.max(max, Number(m[1]))
  if (!max) throw new Error('could not read the newest auction id from the current bazaar page')
  return max
}

const PAGED_ENDPOINT = 'https://www.tibia.com/websiteservices/handle_charactertrades.php'

export function headerAndDetailsToFact(
  header: NonNullable<ReturnType<typeof parseAuctionHeaderFromHtml>>,
  details: ParsedDetails,
  /** Metrics whose lists may be partial (a later page failed to load). */
  partial: string[] = [],
): AuctionFact | null {
  const end = header.auction_end
  if (!end) return null
  const unknown = [...partial]
  // Not a reason to fetch again: the titles are stored and resolve once the wiki catalog has them.
  if (details.unknown_achievements.length) {
    console.log(
      `[parse] auction ${header.auction_id}: ${details.unknown_achievements.length} achievement(s) ` +
        `not in wiki catalog: ${details.unknown_achievements.slice(0, 5).join(', ')}`,
    )
  }

  return {
    auction_id: header.auction_id,
    character_name: header.character_name,
    world: header.world,
    vocation: normalizeVocation(header.vocation),
    sex: normalizeSex(header.sex),
    level: header.level,
    auction_end: toIsoUtc(end),
    auction_end_date: toCetDateString(end),
    bid_value: header.bid_value,
    has_been_bidded: header.has_been_bidded,
    achievement_ids: details.achievement_ids,
    achievement_names: details.achievement_names,
    bestiary_slugs: details.bestiary_slugs,
    bosstiary_slugs: details.bosstiary_slugs,
    quest_keys: details.quest_keys,
    quest_names: details.quest_names,
    item_keys: details.item_keys,
    outfit_slugs: details.outfit_slugs,
    mount_ids: details.mount_ids,
    // Partial lists (a later page failed) are marked unknown, so they are fetched again rather
    // than kept short.
    ...(unknown.length ? { unknown_metrics: unknown } : {}),
    schema: FACT_SCHEMA,
    details: details.details,
    scraped_at: utcIsoNow(),
  }
}

/** Metrics fed by each paginated section, flagged unknown when its later pages fail to load. */
const SECTION_METRIC: Record<PagedSection, string> = {
  ItemSummary: 'item',
  StoreItemSummary: 'item',
  Mounts: 'mount',
  StoreMounts: 'mount',
  Outfits: 'outfit',
  StoreOutfits: 'outfit',
  Familiars: 'familiar',
}

/**
 * Fetch pages 2..N of every paginated section (except `skip`) into `details.paged`, then rebuild
 * the lists. Returns the metrics whose lists stayed partial because a page failed.
 */
async function fetchPagedExtras(
  http: TibiaHttp,
  auctionId: number,
  details: ParsedDetails,
  referer: string,
  skip: ReadonlySet<PagedSection> = new Set(),
): Promise<string[]> {
  const partial = new Set<string>()
  for (const section of Object.keys(PAGED_SECTION_TYPES) as PagedSection[]) {
    if (skip.has(section)) continue
    for (let page = 2; page <= details.pages[section]; page++) {
      try {
        const json = await http.postFormJson<{ AjaxObjects?: { Data?: string }[] }>(
          PAGED_ENDPOINT,
          {
            auctionid: String(auctionId),
            currentpage: String(page),
            type: String(PAGED_SECTION_TYPES[section]),
          },
          referer,
        )
        details.paged[section].push(json.AjaxObjects?.[0]?.Data ?? '')
      } catch (exc) {
        console.log(`[scan] auction ${auctionId}: ${section} page ${page} failed: ${exc}`)
        partial.add(SECTION_METRIC[section])
        break
      }
    }
  }
  applyPagedSections(details)
  return [...partial]
}

/** The auction page's status block says the seller cancelled it. */
function isCancelledPage(html: string): boolean {
  return /class="AuctionInfo"\s*>(?:\s*<[^>]+>)*\s*cancelled/i.test(html)
}

/**
 * What an auction id turned out to be:
 * - `fact`    — a finished or cancelled auction, parsed (a cancelled one is marked `cancelled`:
 *               the page still shows the whole character, which is what rarity counts)
 * - `running` — still open; ask again on a later run
 * - `dead`    — tibia.com shows its "internal error" page (unused id, or an auction it no longer serves)
 */
export type AuctionOutcome =
  | { kind: 'fact'; fact: AuctionFact }
  | { kind: 'running'; end: Date | null }
  | { kind: 'dead' }

/**
 * `includeRunning`: parse an auction that is still open instead of answering `running`; the fact
 * is marked `live` so the sync fetches it again after it ends.
 */
export async function fetchAuctionById(
  http: TibiaHttp,
  auctionId: number,
  { includeRunning = false }: { includeRunning?: boolean } = {},
): Promise<AuctionOutcome> {
  const url = auctionDetailUrl(auctionId)
  const html = await http.getText(url, { referer: PAST_TRADES_URL })
  const header = parseAuctionHeaderFromHtml(html, auctionId)
  if (!header) return { kind: 'dead' }
  // A cancelled auction is over whatever its end date says.
  const cancelled = isCancelledPage(html)
  const running = !cancelled && (!header.auction_end || header.auction_end.getTime() > Date.now())
  if (running && !(includeRunning && header.auction_end)) {
    return { kind: 'running', end: header.auction_end }
  }
  const details = parseDetailsHtml(html)
  const partial = await fetchPagedExtras(http, auctionId, details, url)
  const fact = headerAndDetailsToFact(header, details, partial)
  if (!fact) return { kind: 'dead' }
  if (cancelled) fact.cancelled = true
  return { kind: 'fact', fact: running ? { ...fact, live: true } : fact }
}

/**
 * What refilling a stored fact turned up: the upgraded fact, or why the page can't supply one
 * (`running` would mean the stored fact was wrong about the auction having ended).
 */
export type RefillOutcome =
  | { kind: 'fact'; fact: AuctionFact }
  | { kind: 'running' }
  | { kind: 'dead' }

/**
 * Bring a stored fact up to {@link FACT_SCHEMA} for as few requests as the page allows: the
 * auction page itself (header, lists, every detail section), plus later pages of outfits, mounts,
 * store items and familiars, which rarely need one. Later item pages are skipped (they are most
 * of a full fetch's requests and nothing reads per-item counts): `item_keys` keeps the full list
 * the earlier fetch stored, and `details_partial` records that `details.items` is page 1 only.
 * Items are fetched in full when the stored fact had lost them (`unknown_metrics` has `item`).
 *
 * A cancelled auction is refilled like any other: the page still shows the whole character,
 * which is what rarity counts.
 */
export async function refillAuction(http: TibiaHttp, prev: AuctionFact): Promise<RefillOutcome> {
  const auctionId = prev.auction_id
  const url = auctionDetailUrl(auctionId)
  const html = await http.getText(url, { referer: PAST_TRADES_URL })
  const header = parseAuctionHeaderFromHtml(html, auctionId)
  if (!header?.auction_end) return { kind: 'dead' }
  const cancelled = isCancelledPage(html)
  if (!cancelled && header.auction_end.getTime() > Date.now()) return { kind: 'running' }

  const details = parseDetailsHtml(html)
  if (prev.details && prev.schema === 3 && !prev.unknown_metrics?.length) {
    return { kind: 'fact', fact: withEchoWardens(prev, details) }
  }
  const itemsKnown = !prev.unknown_metrics?.includes('item') && prev.item_keys.length > 0
  const skipItems = itemsKnown && details.pages.ItemSummary > 1
  const partial = await fetchPagedExtras(
    http,
    auctionId,
    details,
    url,
    skipItems ? new Set<PagedSection>(['ItemSummary']) : new Set(),
  )
  const fact = headerAndDetailsToFact(header, details, partial)
  if (!fact) return { kind: 'dead' }
  if (skipItems) {
    fact.item_keys = [...new Set([...prev.item_keys, ...fact.item_keys])].sort()
    fact.details_partial = ['items']
  }
  if (cancelled) fact.cancelled = true
  return { kind: 'fact', fact }
}

/**
 * Schema 3 → 4 needs only the bestiary's Echo Warden column, which is on the auction page itself:
 * keep everything the stored fact has and take the bestiary rows from the page. Rows the page
 * resolves to the same creatures keep their stored values plus the page's echo flag. The stored
 * bestiary is keyed (as schema 3 and 4 store it), so the page's rows are matched to those keys
 * here, and the fact stays schema 4.
 */
function withEchoWardens(prev: AuctionFact, details: ParsedDetails): AuctionFact {
  const stored = prev.details!.bestiary as Record<string, BestiaryProgress>
  const page = resolveBestiaryProgress(
    (details.details.bestiary as BestiaryRow[]).map(([name, step, kills, mastery, echo]) => ({ name, step, kills, mastery, echo })),
  )
  const bestiary: Record<string, BestiaryProgress> = {}
  for (const [key, v] of Object.entries(stored)) {
    const echo = page[key]?.[3]
    bestiary[key] = echo == null ? v : [v[0], v[1], v[2], echo]
  }
  return { ...prev, schema: 4, details: { ...prev.details!, bestiary } }
}
