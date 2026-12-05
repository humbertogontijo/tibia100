/**
 * When ingesting a parsed auction, apply character updates only if the incoming listing’s
 * auction end time is **newer** than the last applied profile snapshot (`profileAuctionEnd`),
 * or if we have no prior profile. Invalid/missing timestamps (`auctionEnd <= 0`) always apply so
 * broken pages do not block updates forever.
 *
 * The same character can appear in the bazaar many times (`auction` has one row per
 * `auction_id`); `characters` is keyed by name, so this gate prevents an **older** listing’s
 * scrape from overwriting a **newer** stored profile pointer (`characters.auction_id`).
 * Owner compendium input merges with the linked listing only (see `@tibia100/shared/compendiumMerge`).
 */
export function shouldApplyBazaarProfileFromAuctionEnd(params: {
  incomingAuctionEndUnixSec: number
  storedProfileAuctionEnd: Date | null | undefined
}): boolean {
  const { incomingAuctionEndUnixSec, storedProfileAuctionEnd } = params
  if (storedProfileAuctionEnd == null) return true
  if (!Number.isFinite(incomingAuctionEndUnixSec) || incomingAuctionEndUnixSec <= 0) return true
  const incoming = new Date(incomingAuctionEndUnixSec * 1000)
  return incoming > storedProfileAuctionEnd
}
