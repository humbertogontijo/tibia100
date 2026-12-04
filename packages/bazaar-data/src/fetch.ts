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
import { parseHistoryPage } from './history_list.ts'
import type { TibiaHttp } from './http_client.ts'
import type { AuctionFact, ListHit } from './models.ts'
import { utcIsoNow } from './models.ts'
import { auctionDetailUrl, historyBazaarUrl, TIBIA_SITE_ROOT } from './urls.ts'

export async function fetchHistoryPage(
  http: TibiaHttp,
  page: number,
): Promise<{ hits: ListHit[]; totalPages: number }> {
  const url = historyBazaarUrl(page)
  const referer = page > 1 ? historyBazaarUrl(1) : TIBIA_SITE_ROOT
  const html = await http.getText(url, { referer })
  return parseHistoryPage(html)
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

export async function fetchAuctionFact(
  http: TibiaHttp,
  auctionId: number,
): Promise<AuctionFact | null> {
  const url = auctionDetailUrl(auctionId)
  const html = await http.getText(url, { referer: historyBazaarUrl(1) })
  const header = parseAuctionHeaderFromHtml(html, auctionId)
  if (!header) return null
  const details = parseDetailsHtml(html)
  try {
    await fetchPagedExtras(http, auctionId, details, url)
  } catch (exc) {
    // Page 1 of outfits/mounts is still useful; flag nothing as unknown for a partial list.
    console.log(`[sync] paged extras failed auction_id=${auctionId}: ${exc}`)
  }
  return headerAndDetailsToFact(header, details)
}

export async function* iterMissingHistoryHits(
  http: TibiaHttp,
  options: {
    knownIds: Set<number>
    maxPages?: number | null
    stopAfterKnown?: number
    floorDate?: string | null
  },
): AsyncGenerator<ListHit> {
  const known_ids = options.knownIds
  const max_pages = options.maxPages ?? null
  const stop_after_known = options.stopAfterKnown ?? 75
  const floor_date = options.floorDate ?? null

  const first = await fetchHistoryPage(http, 1)
  const sample = first.hits[0]?.auction_end_date ?? null
  console.log(`[list] history total_pages=${first.totalPages} oldest_retained≈${sample}`)

  let consecutive_known = 0
  let pages_visited = 0
  const empty_corpus = known_ids.size === 0

  for (let page = first.totalPages; page >= 1; page--) {
    if (max_pages !== null && pages_visited >= max_pages) break
    const { hits, totalPages } =
      page === 1 && pages_visited === 0 ? first : await fetchHistoryPage(http, page)
    const total_pages = totalPages
    void total_pages
    pages_visited += 1
    if (!hits.length) continue

    const newest = hits.reduce((a, h) => (h.auction_end_date > a ? h.auction_end_date : a), hits[0]!.auction_end_date)
    const oldest = hits.reduce((a, h) => (h.auction_end_date < a ? h.auction_end_date : a), hits[0]!.auction_end_date)
    console.log(
      `[list] page ${page}/${first.totalPages} range=${oldest}..${newest} ` +
        `hits=${hits.length} consecutive_known=${consecutive_known}`,
    )

    if (floor_date !== null && newest < floor_date) {
      console.log(`[list] page newest ${newest} < floor ${floor_date}; stop`)
      break
    }

    const sorted = [...hits].sort((a, b) => b.auction_end.getTime() - a.auction_end.getTime())
    for (const hit of sorted) {
      if (floor_date !== null && hit.auction_end_date < floor_date) continue
      if (known_ids.has(hit.auction_id)) {
        consecutive_known += 1
        if (!empty_corpus && consecutive_known >= stop_after_known) {
          console.log(`[list] caught up after ${consecutive_known} consecutive known auctions`)
          return
        }
        continue
      }
      consecutive_known = 0
      yield hit
    }
  }
}