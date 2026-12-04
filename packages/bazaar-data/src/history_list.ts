import * as cheerio from 'cheerio'
import type { CheerioAPI } from 'cheerio'
import type { Element } from 'domhandler'
import { parseTibiaBazaarDateTime, sanitizeHtmlString, toCetDateString } from './datetime.ts'
import type { ListHit } from './models.ts'
import { parseHeaderPartsFromText } from './history_list_parts.ts'

function stringToNumber(text: string): number {
  return Number(text.replace(/,/g, '')) || 0
}

function listPageError($: CheerioAPI): boolean {
  return !$('.Text:contains("Filter Auctions")').length
}

function auctionIdFromBlock($: CheerioAPI, element: Element): number {
  const el = $(element)
  const href =
    el.find('.AuctionCharacterName a').attr('href') ??
    el.find('a[href*="auctionid="]').first().attr('href')
  if (!href) throw new Error('history_list: missing auction link')
  const u = new URL(href, 'https://www.tibia.com')
  const id = u.searchParams.get('auctionid')
  if (!id) throw new Error('history_list: missing auctionid')
  return Number(id)
}

function hasBeenBidded($: CheerioAPI, element: Element): boolean {
  const el = $(element)
  const auctionStatus = el.find('.AuctionInfo').text()
  if (auctionStatus === 'cancelled') return false
  const bidElement = el.find('.ShortAuctionDataBidRow')
  const [bidText] = bidElement.text().split(':')
  return ['Winning Bid', 'Current Bid'].includes(bidText?.trim() ?? '')
}

function bidValue($: CheerioAPI, element: Element): number {
  return stringToNumber($(element).find('.ShortAuctionDataValue b').text())
}

function auctionEndFromBlock($: CheerioAPI, element: Element): Date | null {
  const el = $(element)
  const ts = el.find('.AuctionTimer').attr('data-timestamp')
  if (ts) {
    const n = Number(ts)
    if (n > 0) return new Date(n * 1000)
  }
  let end: Date | null = null
  el.find('.ShortAuctionDataLabel').each((_, labelEl) => {
    const label = sanitizeHtmlString($(labelEl).text()).trim()
    if (label !== 'Auction End:') return
    const valueEl = $(labelEl).next('.ShortAuctionDataValue')
    const parsed = parseTibiaBazaarDateTime(valueEl.text())
    if (parsed) end = parsed
  })
  return end
}

export function parseHistoryLastPage(html: string): number {
  const $ = cheerio.load(html)
  if (listPageError($)) {
    throw new Error('history_list: maintenance_or_invalid_page')
  }
  try {
    const href = $('.PageNavigation .PageLink:last-child a').first().attr('href')
    if (!href) return 1
    const u = new URL(href, 'https://www.tibia.com')
    const p = u.searchParams.get('currentpage')
    return p ? Number(p) : 1
  } catch {
    return 1
  }
}

export function parseHistoryPage(html: string): { hits: ListHit[]; totalPages: number } {
  const $ = cheerio.load(html)
  if (listPageError($)) {
    throw new Error('history_list: maintenance_or_invalid_page')
  }

  const totalPages = parseHistoryLastPage(html)
  const hits: ListHit[] = []

  $('.Auction').each((_, element) => {
    try {
      const auction_id = auctionIdFromBlock($, element)
      const auction_end = auctionEndFromBlock($, element)
      if (!auction_end) return

      const el = $(element)
      const character_name =
        el.find('.AuctionCharacterName a').text().trim() ||
        el.find('.AuctionCharacterName').text().trim()
      const world = el.find('.AuctionHeader a').first().text().trim()
      const headerParts = parseHeaderPartsFromText(el.find('.AuctionHeader').text())

      hits.push({
        auction_id,
        auction_end,
        auction_end_date: toCetDateString(auction_end),
        bid_value: bidValue($, element),
        has_been_bidded: hasBeenBidded($, element),
        character_name,
        world,
        level: headerParts.level,
        vocation: headerParts.vocation,
        sex: headerParts.sex,
      })
    } catch {
      /* skip malformed rows */
    }
  })

  return { hits, totalPages }
}