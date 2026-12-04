/**
 * Char Bazaar auction details → canonical keys (see `canon.ts`).
 *
 * Sections are addressed by their container id (`#Achievements`, `#BestiaryProgress`, …).
 * Every list section renders all rows in the DOM; the "(N more entries) [show all]" footer is a
 * client-side toggle, so we only need to skip header / footer rows. Outfits and mounts are the
 * exception: only page 1 is embedded and the rest is served by `handle_charactertrades.php`
 * (see `pagedSections` + `fetch.ts`).
 */
import * as cheerio from 'cheerio'
import type { CheerioAPI } from 'cheerio'
import type { Element } from 'domhandler'
import { creatureKey, questKey, resolveAchievementId } from './canon.ts'

export type ParsedDetails = {
  achievement_ids: string[]
  /** Achievement titles we could not map to an id (new achievements missing from the wiki). */
  unknown_achievements: string[]
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  quest_keys: string[]
  item_keys: string[]
  outfit_slugs: string[]
  mount_ids: string[]
  /** Last page number per paginated section (1 = nothing more to fetch). */
  pages: Record<PagedSection, number>
}

/** `type` values for `handle_charactertrades.php`. */
export const PAGED_SECTION_TYPES = {
  ItemSummary: 0,
  StoreItemSummary: 1,
  Mounts: 2,
  StoreMounts: 3,
  Outfits: 4,
  StoreOutfits: 5,
} as const

export type PagedSection = keyof typeof PAGED_SECTION_TYPES

const SKIP_ROW_CLASSES = ['LabelH', 'IndicateMoreEntries']

function clean(text: string): string {
  return text.replace(/ /g, ' ').replace(/\s+/g, ' ').trim()
}

/** Data rows of `#<id> table.TableContent`, minus header and "more entries" rows. */
function contentRows($: CheerioAPI, id: string): Element[] {
  const rows: Element[] = []
  $(`#${id} table.TableContent tr`).each((_, tr) => {
    const $tr = $(tr)
    const cls = ($tr.attr('class') ?? '').split(/\s+/)
    if (cls.some((c) => SKIP_ROW_CLASSES.includes(c))) return
    if ($tr.find('.IndicateMoreEntriesText, .ShowMoreOrLess').length) return
    if ($tr.find('table').length) return
    rows.push(tr as Element)
  })
  return rows
}

function singleCellNames($: CheerioAPI, id: string): string[] {
  const names: string[] = []
  for (const tr of contentRows($, id)) {
    const tds = $(tr).children('td')
    if (tds.length !== 1) continue
    const text = clean($(tds[0]).text())
    // Empty-state rows: "No achievements.", "No quest line finished yet.", …
    if (!text || /^no .* (yet|available)/i.test(text) || /^no [^.]*\.$/i.test(text)) continue
    names.push(text)
  }
  return names
}

function progressNames($: CheerioAPI, id: string): string[] {
  const names: string[] = []
  for (const tr of contentRows($, id)) {
    const tds = $(tr).children('td')
    if (tds.length < 3) continue
    const step = clean($(tds[0]).text())
    if (!/^[0-4]$/.test(step)) continue
    const name = clean($(tds[2]).text())
    if (name) names.push(name)
  }
  return names
}

export function outfitKeysFromHtml(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/\/outfits\/(\d+)_(\d+)\.gif/g)) out.push(`${m[1]}:${m[2]}`)
  return out
}

export function mountIdsFromHtml(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/\/mounts\/(\d+)\.gif/g)) out.push(m[1]!)
  return out
}

export function objectIdsFromHtml(html: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/\/objects\/(\d+)\.gif/g)) out.push(m[1]!)
  return out
}

function blockPageHtml($: CheerioAPI, id: string): string {
  return $(`#${id} .BlockPage`).first().html() ?? ''
}

function lastPage($: CheerioAPI, id: string): number {
  let last = 1
  $(`#${id} .PageLink a`).each((_, a) => {
    const m = ($(a).attr('href') ?? '').match(/currentpage=(\d+)/)
    if (m) last = Math.max(last, Number(m[1]))
  })
  return last
}

const sortedUnique = (xs: Iterable<string>) => [...new Set(xs)].sort()

export function parseDetailsHtml(html: string): ParsedDetails {
  const $ = cheerio.load(html)

  const achievementIds: string[] = []
  const unknown: string[] = []
  for (const title of singleCellNames($, 'Achievements')) {
    const id = resolveAchievementId(title)
    if (id) achievementIds.push(id)
    else unknown.push(title)
  }

  const pages = {} as Record<PagedSection, number>
  for (const id of Object.keys(PAGED_SECTION_TYPES) as PagedSection[]) {
    pages[id] = lastPage($, id)
  }

  return {
    achievement_ids: sortedUnique(achievementIds),
    unknown_achievements: sortedUnique(unknown),
    bestiary_slugs: sortedUnique(progressNames($, 'BestiaryProgress').map(creatureKey)),
    bosstiary_slugs: sortedUnique(progressNames($, 'BosstiaryProgress').map(creatureKey)),
    quest_keys: sortedUnique(singleCellNames($, 'CompletedQuestLines').map(questKey)),
    item_keys: sortedUnique(objectIdsFromHtml(blockPageHtml($, 'ItemSummary'))),
    outfit_slugs: sortedUnique([
      ...outfitKeysFromHtml(blockPageHtml($, 'Outfits')),
      ...outfitKeysFromHtml(blockPageHtml($, 'StoreOutfits')),
    ]),
    mount_ids: sortedUnique([
      ...mountIdsFromHtml(blockPageHtml($, 'Mounts')),
      ...mountIdsFromHtml(blockPageHtml($, 'StoreMounts')),
    ]),
    pages,
  }
}
