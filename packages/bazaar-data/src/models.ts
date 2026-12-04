export type AuctionFact = {
  auction_id: number
  character_name: string
  world: string
  vocation: string
  sex: string
  level: number
  auction_end: string
  auction_end_date: string
  bid_value: number
  has_been_bidded: boolean
  achievement_ids: string[]
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  quest_keys: string[]
  item_keys: string[]
  outfit_slugs: string[]
  mount_ids: string[]
  /**
   * Metrics whose lists could not be captured for this auction (e.g. scraped by a broken parser).
   * Stats exclude the auction from that metric's population instead of counting it as "has none".
   */
  unknown_metrics?: string[]
  scraped_at: string
}

export type ListHit = {
  auction_id: number
  auction_end: Date
  auction_end_date: string
  bid_value: number
  has_been_bidded: boolean
  character_name: string
  world: string
  level: number
  vocation: string
  sex: string
}

export function utcIsoNow(): string {
  const d = new Date()
  d.setUTCSeconds(d.getUTCSeconds(), 0)
  d.setUTCMilliseconds(0)
  return d.toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

export function auctionFactToRow(fact: AuctionFact): AuctionFact {
  return fact
}

export function rowToAuctionFact(row: Record<string, unknown>): AuctionFact {
  return {
    auction_id: Number(row.auction_id),
    character_name: String(row.character_name ?? ''),
    world: String(row.world ?? ''),
    vocation: String(row.vocation ?? ''),
    sex: String(row.sex ?? ''),
    level: Number(row.level ?? 0),
    auction_end: String(row.auction_end ?? ''),
    auction_end_date: String(row.auction_end_date ?? ''),
    bid_value: Number(row.bid_value ?? 0),
    has_been_bidded: Boolean(row.has_been_bidded),
    achievement_ids: stringArray(row.achievement_ids),
    bestiary_slugs: stringArray(row.bestiary_slugs),
    bosstiary_slugs: stringArray(row.bosstiary_slugs),
    quest_keys: stringArray(row.quest_keys),
    item_keys: stringArray(row.item_keys),
    outfit_slugs: stringArray(row.outfit_slugs),
    mount_ids: stringArray(row.mount_ids),
    ...(Array.isArray(row.unknown_metrics) && row.unknown_metrics.length
      ? { unknown_metrics: stringArray(row.unknown_metrics) }
      : {}),
    scraped_at: String(row.scraped_at ?? utcIsoNow()),
  }
}

function stringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v.map((x) => String(x))
}