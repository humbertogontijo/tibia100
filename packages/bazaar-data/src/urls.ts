/** Tibia Char Bazaar URLs (aligned with tibiapy `BazaarType.HISTORY` / `get_auction_url`). */

export const TIBIA_SITE_ROOT = 'https://www.tibia.com/'

export function historyBazaarUrl(page: number): string {
  if (page <= 1) {
    return 'https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades'
  }
  return `https://www.tibia.com/charactertrade/?subtopic=pastcharactertrades&currentpage=${page}`
}

/** Matured auction details (tibiapy default). */
export function auctionDetailUrl(auctionId: number): string {
  return `https://www.tibia.com/charactertrade/?subtopic=currentcharactertrades&page=details&auctionid=${auctionId}`
}