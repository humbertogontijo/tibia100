/**
 * Scraper **package** domains: IDs, types, and cron-based schedules.
 * Synthetic jobs (API-only) are *not* part of these unions; register them in `@tibia100/worker`.
 */

export const SCRAPER_IDS = ['tibia-data', 'tibia-wiki', 'tibia-official'] as const
export type ScraperId = (typeof SCRAPER_IDS)[number]

export const TIBIA_DATA_DOMAIN_IDS = [
  'boostablebosses',
  'character',
  'creature',
  'fansite',
  'guild',
  'house',
  'killstatistics',
  'news',
  'spell',
  'world',
] as const
export type TibiaDataDomainId = (typeof TIBIA_DATA_DOMAIN_IDS)[number]

export const TIBIA_WIKI_DOMAIN_IDS = [
  'achievement',
  'outfit',
  'quest',
  'item',
  'mount',
  'bestiary',
  'bosstiary',
] as const
export type TibiaWikiDomainId = (typeof TIBIA_WIKI_DOMAIN_IDS)[number]

export const TIBIA_OFFICIAL_DOMAIN_IDS = ['auction'] as const
export type TibiaOfficialDomainId = (typeof TIBIA_OFFICIAL_DOMAIN_IDS)[number]

/** Cron schedule; use `timeZone: 'UTC'` for Tibia.com-aligned times. */
export type DomainScheduleCron = {
  kind: 'cron'
  /** Standard 5-field cron (minute hour dom month dow). */
  expression: string
  timeZone: string
}

export type PackageDomainId =
  | TibiaDataDomainId
  | TibiaWikiDomainId
  | TibiaOfficialDomainId

export type ScraperDomainDefinition = {
  scraperId: ScraperId
  domainId: PackageDomainId
  schedule: DomainScheduleCron
  /** For Graphile `job_key` namespacing. */
  jobKey: string
}
