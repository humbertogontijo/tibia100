/**
 * Char Bazaar URLs. Auctions are read one id at a time from the past-trades detail page; a
 * finished auction's page never changes, so a fact scraped once is final.
 */

export const TIBIA_SITE_ROOT = 'https://www.tibia.com/'

export const PAST_TRADES_URL = 'https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades'

/** Current auctions sorted by start date, newest first: the top ids are the newest auctions. */
export const NEWEST_AUCTIONS_URL =
  'https://www.tibia.com/charactertrade/?subtopic=currentcharactertrades&order_column=103&order_direction=0'

export function auctionDetailUrl(auctionId: number): string {
  return `${PAST_TRADES_URL}&page=details&auctionid=${auctionId}`
}
