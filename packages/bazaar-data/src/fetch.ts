import { parseAuctionHeaderFromHtml } from './auction_header.ts'
import { toCetDateString, toIsoUtc } from './datetime.ts'
import { normalizeSex, normalizeVocation } from './canon.ts'
import {
  mountIdsFromHtml,
  outfitKeysFromHtml,
  PAGED_SECTION_TYPES,
  parseDetailsHtml,
  type PagedSection,
  type ParsedDetails,
} from './details_html.ts'
import type { TibiaHttp } from './http_client.ts'
import type { AuctionFact } from './models.ts'
import { utcIsoNow } from './models.ts'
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
): AuctionFact | null {
  const end = header.auction_end
  if (!end) return null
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
    bestiary_slugs: details.bestiary_slugs,
    bosstiary_slugs: details.bosstiary_slugs,
    quest_keys: details.quest_keys,
    item_keys: details.item_keys,
    outfit_slugs: details.outfit_slugs,
    mount_ids: details.mount_ids,
    // An achievement the wiki catalog does not know yet would be silently dropped. Mark the
    // list unknown instead, so stats skip it and the next sync (with a fresher catalog,
    // `bun run wiki:build`) fetches the auction again.
    ...(details.unknown_achievements.length ? { unknown_metrics: ['achievement'] } : {}),
    scraped_at: utcIsoNow(),
  }
}

/** Fetch pages 2..N of the outfit/mount sections and merge them into `details`. */
async function fetchPagedExtras(
  http: TibiaHttp,
  auctionId: number,
  details: ParsedDetails,
  referer: string,
): Promise<void> {
  const targets: [PagedSection, 'outfit_slugs' | 'mount_ids', (html: string) => string[]][] = [
    ['Outfits', 'outfit_slugs', outfitKeysFromHtml],
    ['StoreOutfits', 'outfit_slugs', outfitKeysFromHtml],
    ['Mounts', 'mount_ids', mountIdsFromHtml],
    ['StoreMounts', 'mount_ids', mountIdsFromHtml],
  ]
  for (const [section, field, extract] of targets) {
    for (let page = 2; page <= details.pages[section]; page++) {
      const json = await http.postFormJson<{ AjaxObjects?: { Data?: string }[] }>(
        PAGED_ENDPOINT,
        {
          auctionid: String(auctionId),
          currentpage: String(page),
          type: String(PAGED_SECTION_TYPES[section]),
        },
        referer,
      )
      const html = json.AjaxObjects?.[0]?.Data ?? ''
      details[field] = [...new Set([...details[field], ...extract(html)])].sort()
    }
  }
}

/**
 * What an auction id turned out to be:
 * - `fact`      — a finished auction (sold or not), parsed
 * - `running`   — still open; ask again on a later run
 * - `cancelled` — never ran to completion; nothing to keep
 * - `dead`      — tibia.com shows its "internal error" page (unused id, or an auction it no longer serves)
 */
export type AuctionOutcome =
  | { kind: 'fact'; fact: AuctionFact }
  | { kind: 'running'; end: Date | null }
  | { kind: 'cancelled' }
  | { kind: 'dead' }

export async function fetchAuctionById(http: TibiaHttp, auctionId: number): Promise<AuctionOutcome> {
  const url = auctionDetailUrl(auctionId)
  const html = await http.getText(url, { referer: PAST_TRADES_URL })
  const header = parseAuctionHeaderFromHtml(html, auctionId)
  if (!header) return { kind: 'dead' }
  if (/class="AuctionInfo"\s*>(?:\s*<[^>]+>)*\s*cancelled/i.test(html)) return { kind: 'cancelled' }
  if (!header.auction_end || header.auction_end.getTime() > Date.now()) {
    return { kind: 'running', end: header.auction_end }
  }
  const details = parseDetailsHtml(html)
  try {
    await fetchPagedExtras(http, auctionId, details, url)
  } catch (exc) {
    // Page 1 of outfits/mounts is still useful; flag nothing as unknown for a partial list.
    console.log(`[scan] paged extras failed auction_id=${auctionId}: ${exc}`)
  }
  const fact = headerAndDetailsToFact(header, details)
  return fact ? { kind: 'fact', fact } : { kind: 'dead' }
}
