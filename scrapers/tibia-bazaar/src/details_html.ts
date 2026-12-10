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
import { achievementIdsFromNames, creatureKey, questKey } from './canon.ts'
import { parseTibiaBazaarDateTime, toIsoUtc } from './datetime.ts'
import type { AuctionDetails, BestiaryRow, BosstiaryRow } from './models.ts'

export type ParsedDetails = {
  achievement_ids: string[]
  /** Achievement titles as listed (what facts store; ids are derived from these). */
  achievement_names: string[]
  /** Achievement titles we could not map to an id (new achievements missing from the wiki). */
  unknown_achievements: string[]
  /** The bestiary / bosstiary rows' names, lower-cased to letters and digits (not catalog keys). */
  bestiary_slugs: string[]
  bosstiary_slugs: string[]
  quest_keys: string[]
  /** Completed quest lines as listed (what facts store; `quest_keys` are derived from these). */
  quest_names: string[]
  item_keys: string[]
  outfit_slugs: string[]
  mount_ids: string[]
  /** Everything else on the page (see {@link AuctionDetails}). */
  details: AuctionDetails
  /** Last page number per paginated section (1 = nothing more to fetch). */
  pages: Record<PagedSection, number>
  /**
   * HTML of each fetched page of the paginated sections. `fetch.ts` appends pages 2..N, then
   * {@link applyPagedSections} rebuilds the lists from all of them.
   */
  paged: Record<PagedSection, string[]>
}

/** `type` values for `handle_charactertrades.php`. */
export const PAGED_SECTION_TYPES = {
  ItemSummary: 0,
  StoreItemSummary: 1,
  Mounts: 2,
  StoreMounts: 3,
  Outfits: 4,
  StoreOutfits: 5,
  Familiars: 6,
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

// ---- values -----------------------------------------------------------------------------------

/** `"Hit Points:"` → `hit_points`. */
function snakeKey(label: string): string {
  return clean(label)
    .replace(/:$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

/** `"6,175"` → 6175; `"38 x"` → 38; NaN when the text is not a whole number. */
function int(text: string): number {
  const t = clean(text).replace(/\s*x$/i, '').replace(/,/g, '')
  return /^-?\d+$/.test(t) ? Number(t) : Number.NaN
}

/** General-block value: number, yes/no → boolean, date → ISO, else the text as shown. */
function labelValue(text: string): number | boolean | string {
  const t = clean(text)
  const n = int(t)
  if (!Number.isNaN(n)) return n
  if (/^yes$/i.test(t)) return true
  if (/^no$/i.test(t)) return false
  if (/^[A-Z][a-z]{2} \d{2} \d{4}, \d{2}:\d{2}(:\d{2})? CES?T$/.test(t)) {
    const d = parseTibiaBazaarDateTime(t)
    if (d) return toIsoUtc(d)
  }
  return t
}

/** `<span class="LabelV">Label:</span><div>value</div>` pairs inside a block. */
function labelPairs($: CheerioAPI, scope: string): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {}
  $(`${scope} .LabelV`).each((_, el) => {
    const key = snakeKey($(el).text())
    if (key) out[key] = labelValue($(el).next().text())
  })
  return out
}

/** Cells of every data row in a section (header / footer rows skipped). */
function rowCells($: CheerioAPI, id: string): Element[][] {
  return contentRows($, id).map((tr) => $(tr).children('td').toArray() as Element[])
}

const isYesIcon = ($: CheerioAPI, td: Element) =>
  /icon_yes/.test($(td).find('img').attr('src') ?? '') ? 1 : 0

// ---- paginated icon sections ------------------------------------------------------------------

/** Item key for a `.CVIconObject` (`"34097"` or `"34097:t2"`) and its amount. */
function itemIcon($: CheerioAPI, el: Element): [string, number] | null {
  const id = ($(el).find('img').attr('src') ?? '').match(/\/objects\/(\d+)\.gif/)?.[1]
  if (!id) return null
  const title = $(el).attr('title') ?? ''
  const tier = title.match(/\(tier (\d+)\)/i)?.[1]
  const amount = int($(el).find('.ObjectAmount').text()) || int(title.match(/^(\d[\d,]*)x /)?.[1] ?? '')
  return [tier ? `${id}:t${tier}` : id, amount || 1]
}

function itemCounts(pages: string[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const html of pages) {
    const $ = cheerio.load(html)
    $('.CVIconObject').each((_, el) => {
      const hit = itemIcon($, el as Element)
      if (hit) out[hit[0]] = (out[hit[0]] ?? 0) + hit[1]
    })
  }
  return out
}

const fromPages = (pages: string[], extract: (html: string) => string[]) =>
  sortedUnique(pages.flatMap(extract))

function familiarIds(html: string): string[] {
  return [...html.matchAll(/\/summons\/(\d+)\.gif/g)].map((m) => m[1]!)
}

/** Rebuild every list that comes from a paginated section, from all fetched pages. */
export function applyPagedSections(d: ParsedDetails): void {
  const p = d.paged
  d.details.items = itemCounts(p.ItemSummary)
  d.details.store_items = itemCounts(p.StoreItemSummary)
  d.item_keys = sortedUnique(Object.keys(d.details.items).map((k) => k.split(':')[0]!))
  d.details.store_outfit_slugs = fromPages(p.StoreOutfits, outfitKeysFromHtml)
  d.details.store_mount_ids = fromPages(p.StoreMounts, mountIdsFromHtml)
  d.outfit_slugs = sortedUnique([
    ...fromPages(p.Outfits, outfitKeysFromHtml),
    ...d.details.store_outfit_slugs,
  ])
  d.mount_ids = sortedUnique([...fromPages(p.Mounts, mountIdsFromHtml), ...d.details.store_mount_ids])
  d.details.familiars = fromPages(p.Familiars, familiarIds)
}

// ---- the rest of the page ---------------------------------------------------------------------

function parseOtherSections($: CheerioAPI): AuctionDetails {
  const startLabel = $('.ShortAuctionDataLabel')
    .filter((_, el) => /auction start/i.test($(el).text()))
    .first()
  const start = parseTibiaBazaarDateTime(startLabel.next().text())
  const look = ($('.AuctionOutfitImage').attr('src') ?? '').match(/\/outfits\/(\d+)_(\d+)\.gif/)

  const featured: string[] = []
  $('.AuctionItemsViewBox .CVIconObject').each((_, el) => {
    const hit = itemIcon($, el as Element)
    if (hit) featured.push(hit[0])
  })

  const skills: AuctionDetails['skills'] = {}
  $('#General .LabelColumn').each((_, el) => {
    const level = int($(el).next('.LevelColumn').text())
    const pct = Number.parseFloat($(el).parent().find('.PercentageString').text())
    if (!Number.isNaN(level)) skills[snakeKey($(el).text())] = [level, Number.isNaN(pct) ? 0 : pct]
  })

  const blessings: AuctionDetails['blessings'] = {}
  for (const [amount, name] of rowCells($, 'Blessings')) {
    const n = int($(amount!).text())
    if (name && !Number.isNaN(n)) blessings[clean($(name).text())] = n
  }

  const charms: AuctionDetails['charms'] = {}
  for (const [cost, type, name, grade] of rowCells($, 'Charms')) {
    if (!name || !grade) continue
    charms[clean($(name).text())] = [clean($(type!).text()), int($(grade).text()), int($(cost!).text())]
  }

  // Rows as the page lists them, names as shown: matching them to catalog keys (three "Butterfly"
  // rows, say) is processing's job.
  const bestiary: BestiaryRow[] = []
  for (const [step, kills, name, mastery, echo] of rowCells($, 'BestiaryProgress')) {
    const s = int($(step!).text())
    if (!name || Number.isNaN(s)) continue
    const row: BestiaryRow = [clean($(name).text()), s, int($(kills!).text()), mastery ? isYesIcon($, mastery) : 0]
    // The "Echo Warden" column (killed / not killed); pages without it leave it out.
    bestiary.push(echo ? [...row, isYesIcon($, echo)] : row)
  }

  const bosstiary: BosstiaryRow[] = []
  for (const [step, kills, name] of rowCells($, 'BosstiaryProgress')) {
    const s = int($(step!).text())
    if (!name || Number.isNaN(s)) continue
    bosstiary.push([clean($(name).text()), s, int($(kills!).text())])
  }

  const gems: string[][] = []
  for (const [gem, ...mods] of rowCells($, 'RevealedGems')) {
    const name = $(gem!).find('.Gem').attr('title')
    if (!name) continue
    // A column can hold several mods, one per <br>-separated line; join them with "; ".
    const texts = mods.map((td) =>
      ($(td).find('span').html() ?? '')
        .split(/<br\s*\/?>/i)
        .map((line) => clean(cheerio.load(line).text()))
        .filter(Boolean)
        .join('; '),
    )
    while (texts.length && !texts[texts.length - 1]) texts.pop()
    gems.push([name, ...texts])
  }

  const fragments = (id: string): [string, string][] =>
    rowCells($, id)
      .filter((tds) => tds.length >= 2)
      .map(([grade, mod]) => [clean($(grade!).text()), clean($(mod!).text())])

  const proficiencies: AuctionDetails['proficiencies'] = {}
  for (const [weapon, level, progress, mastery] of rowCells($, 'Proficiencies')) {
    const m = clean($(level!).text()).match(/^(\d+)\/(\d+)$/)
    if (!weapon || !m) continue
    proficiencies[clean($(weapon).text())] = [
      Number(m[1]),
      Number(m[2]),
      int($(progress!).text()),
      mastery ? isYesIcon($, mastery) : 0,
    ]
  }

  return {
    auction_start: start ? toIsoUtc(start) : null,
    outfit_look: look ? `${look[1]}:${look[2]}` : null,
    featured_items: featured,
    general: labelPairs($, '#General'),
    skills,
    // Paged sections: filled by applyPagedSections.
    items: {},
    store_items: {},
    store_outfit_slugs: [],
    store_mount_ids: [],
    familiars: [],
    blessings,
    imbuements: sortedUnique(singleCellNames($, 'Imbuements')),
    charms,
    map_areas: sortedUnique(singleCellNames($, 'CompletedCyclopediaMapAreas')),
    // The first Titles table is a note ("The list of character titles was updated on …").
    titles: sortedUnique(singleCellNames($, 'Titles').filter((t) => !/^the list of character titles/i.test(t))),
    bestiary,
    bosstiary,
    bounty_talisman: labelPairs($, '#BountyTalisman'),
    gems,
    fragments: { supreme: fragments('FragmentProgressSupreme'), basic: fragments('FragmentProgressBasic') },
    proficiencies,
  }
}

export function parseDetailsHtml(html: string): ParsedDetails {
  const $ = cheerio.load(html)

  const achievementNames = singleCellNames($, 'Achievements')
  const resolved = achievementIdsFromNames(achievementNames)

  const pages = {} as Record<PagedSection, number>
  const paged = {} as Record<PagedSection, string[]>
  for (const id of Object.keys(PAGED_SECTION_TYPES) as PagedSection[]) {
    pages[id] = lastPage($, id)
    paged[id] = [blockPageHtml($, id)]
  }

  const details = parseOtherSections($)
  const questNames = sortedUnique(singleCellNames($, 'CompletedQuestLines'))
  const rowKeys = (rows: readonly [string, ...number[]][]) => sortedUnique(rows.map((r) => creatureKey(r[0])).filter(Boolean))
  const parsed: ParsedDetails = {
    achievement_ids: resolved.ids,
    achievement_names: sortedUnique(achievementNames),
    unknown_achievements: resolved.unknown,
    bestiary_slugs: rowKeys(details.bestiary as BestiaryRow[]),
    bosstiary_slugs: rowKeys(details.bosstiary as BosstiaryRow[]),
    quest_keys: sortedUnique(questNames.map(questKey).filter(Boolean)),
    quest_names: questNames,
    item_keys: [],
    outfit_slugs: [],
    mount_ids: [],
    details,
    pages,
    paged,
  }
  applyPagedSections(parsed)
  return parsed
}
