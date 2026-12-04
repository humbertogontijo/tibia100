import * as cheerio from 'cheerio'
import type { Element } from 'domhandler'
import { parseTibiaBazaarDateTime, sanitizeHtmlString } from './datetime.ts'
import { parseHeaderPartsFromText } from './history_list_parts.ts'

export type ParsedAuctionHeader = {
  auction_id: number
  character_name: string
  world: string
  vocation: string
  sex: string
  level: number
  auction_end: Date | null
  bid_value: number
  has_been_bidded: boolean
}

function stringToNumber(text: string): number {
  return Number(text.replace(/,/g, '')) || 0
}

function auctionEndFromBlock(
  $: cheerio.CheerioAPI,
  root: cheerio.Cheerio<Element>,
): Date | null {
  const timer = root.find('.AuctionTimer').first()
  const ts = timer.attr('data-timestamp')
  if (ts) {
    const n = Number(ts)
    if (n > 0) return new Date(n * 1000)
  }
  let end: Date | null = null
  root.find('.ShortAuctionDataLabel').each((_, el) => {
    const label = sanitizeHtmlString($(el).text()).trim()
    if (label !== 'Auction End:') return
    const valueEl = $(el).next('.ShortAuctionDataValue')
    const parsed = parseTibiaBazaarDateTime(valueEl.text())
    if (parsed) end = parsed
  })
  return end
}

function hasBeenBidded(
  $: cheerio.CheerioAPI,
  root: cheerio.Cheerio<Element>,
): boolean {
  const auctionStatus = root.find('.AuctionInfo').text()
  if (auctionStatus === 'cancelled') return false
  const bidElement = root.find('.ShortAuctionDataBidRow')
  const [bidText] = bidElement.text().split(':')
  return ['Winning Bid', 'Current Bid'].includes(bidText?.trim() ?? '')
}

export function parseAuctionHeaderFromHtml(html: string, auctionIdHint?: number): ParsedAuctionHeader | null {
  const $ = cheerio.load(html)
  const root = $('.Auction').first()
  if (!root.length) return null

  let auction_id = auctionIdHint ?? 0
  const nameLink = root.find('.AuctionCharacterName a').first()
  const href = nameLink.attr('href')
  if (href) {
    try {
      const u = new URL(href, 'https://www.tibia.com')
      const id = u.searchParams.get('auctionid')
      if (id) auction_id = Number(id)
    } catch {
      /* ignore */
    }
  }
  if (!auction_id) {
    const onclick = root.find('.DisplayOptionsButton a.BigButtonText').attr('onclick') ?? ''
    const m = onclick.match(/auctionid=(\d+)/)
    if (m) auction_id = Number(m[1])
  }

  const character_name =
    nameLink.text().trim() || root.find('.AuctionCharacterName').first().text().trim()
  const world = root.find('.AuctionHeader a').first().text().trim()
  const headerParts = parseHeaderPartsFromText(root.find('.AuctionHeader').text())
  const auction_end = auctionEndFromBlock($, root)
  const bid_value = stringToNumber(root.find('.ShortAuctionDataValue b').first().text())

  return {
    auction_id,
    character_name,
    world,
    vocation: headerParts.vocation,
    sex: headerParts.sex,
    level: headerParts.level,
    auction_end,
    bid_value,
    has_been_bidded: hasBeenBidded($, root),
  }
}