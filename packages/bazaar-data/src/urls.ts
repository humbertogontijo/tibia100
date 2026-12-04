/**
 * Tibia Char Bazaar URLs. We only read **past** (finished) auctions: their pages never change,
 * so a fact scraped once is final and never needs re-fetching.
 */

export const TIBIA_SITE_ROOT = 'https://www.tibia.com/'

const PAST_TRADES = 'https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades'

export function historyBazaarUrl(page: number): string {
  return page <= 1 ? PAST_TRADES : `${PAST_TRADES}&currentpage=${page}`
}

export function auctionDetailUrl(auctionId: number): string {
  return `${PAST_TRADES}&page=details&auctionid=${auctionId}`
}
