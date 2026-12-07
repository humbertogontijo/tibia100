/**
 * Parse Tibia achievement pastes: HTML from account page, devtools-style blocks
 * (`Achievement` vs `Achievement:`), or plain name-per-line lists.
 */
import * as cheerio from 'cheerio'
import type { CheerioAPI } from 'cheerio'
import type { Element } from 'domhandler'
import { dedupeCompendiumAchievementIds } from './achievementSlug'
import type { ParsedAchievementCatalog } from './achievementTypes'
import { resolveAchievementIdForAuctionTitle } from './catalog/achievementCatalogLookup'
import type { PublicWikiCatalog } from './catalog/wikiCatalogTypes'

export type { ParsedAchievementCatalog }

export type ParsedAchievementPaste = {
  /** All achievements referenced (catalog upserts) */
  catalog: ParsedAchievementCatalog[]
  /** Tibia client achievement ids the character has unlocked */
  earnedIds: string[]
  /** How the paste was interpreted */
  mode: 'html' | 'structured'
}

function trimStr(s: string): string {
  return s.replace(/\u00a0/g, ' ').trim()
}

function parseBool(s: string): boolean {
  const t = s.toLowerCase()
  return t === 'true' || t === '1' || t === 'yes'
}

function parseStructuredFieldLine(line: string): { key: string; value: string } | null {
  const m = line.match(/^\s*([a-zA-Z_]+)\s*:\s*(.+)$/)
  if (!m) return null
  const key = m[1].toLowerCase()
  let value = m[2].trim()
  if (
    (value.startsWith("'") && value.endsWith("'")) ||
    (value.startsWith('"') && value.endsWith('"'))
  ) {
    value = value.slice(1, -1)
  }
  return { key, value }
}

function pushParsedAchievement(
  wiki: PublicWikiCatalog | null,
  catalog: ParsedAchievementCatalog[],
  earnedIds: string[],
  title: string,
  description: string | null,
  grade: number | null,
  secret: boolean,
  earned: boolean,
) {
  const achievementId = resolveAchievementIdForAuctionTitle(wiki, title)
  if (!achievementId) return
  catalog.push({
    achievementId,
    displayName: title.trim(),
    description,
    grade,
    secret,
  })
  if (earned) earnedIds.push(achievementId)
}

/** DevTools / console style blocks: `Achievement` (earned) vs `Achievement:` (catalog only). */
function parseStructuredText(
  raw: string,
  wiki: PublicWikiCatalog | null,
): ParsedAchievementPaste | null {
  const lines = raw.split(/\r?\n/)
  /** Header line: exactly `Achievement` or `Achievement:` (optional spaces) */
  const headerRe = /^\s*Achievement\s*(?::\s*)?$/
  let sawHeader = false
  const catalog: ParsedAchievementCatalog[] = []
  const earnedIds: string[] = []

  let i = 0
  while (i < lines.length) {
    const trimmed = lines[i].trim()
    if (!headerRe.test(trimmed)) {
      i += 1
      continue
    }
    sawHeader = true
    const catalogOnly = /:\s*$/.test(trimmed)
    i += 1
    const fields: Record<string, string> = {}
    while (i < lines.length) {
      const t = lines[i].trim()
      if (headerRe.test(t)) break
      const parsed = parseStructuredFieldLine(lines[i])
      if (parsed) {
        fields[parsed.key] = parsed.value
      }
      i += 1
    }
    const title = fields.title
    if (!title) continue
    const description = fields.description?.trim() ?? null
    const gradeRaw = fields.grade
    const g = gradeRaw != null && gradeRaw !== '' ? parseInt(gradeRaw, 10) : NaN
    const grade = Number.isFinite(g) && g >= 1 && g <= 4 ? g : null
    const secret = fields.secret != null ? parseBool(fields.secret) : false
    pushParsedAchievement(
      wiki,
      catalog,
      earnedIds,
      title,
      description,
      grade,
      secret,
      !catalogOnly,
    )
  }

  if (!sawHeader || catalog.length === 0) return null
  return { catalog, earnedIds: dedupeCompendiumAchievementIds(earnedIds), mode: 'structured' }
}

function isCompletionImageInFirstCell($: CheerioAPI, img: Element): boolean {
  const src = ($(img).attr('src') ?? '').toLowerCase()
  if (!src) return false
  if (src.includes('achievement-secret')) return false
  if (src.includes('achievement-grade-symbol')) return false
  if (src.includes('back-to-top')) return false
  if (src.includes('tibia.com')) {
    // Any other Tibia achievement/account art in col1 = obtained marker
    return true
  }
  return false
}

function parseHtmlTable(raw: string, wiki: PublicWikiCatalog | null): ParsedAchievementPaste | null {
  if (!/<\s*table/i.test(raw) && !/<\s*tr/i.test(raw)) return null
  const $ = cheerio.load(raw)
  let grade: number | null = null
  const catalog: ParsedAchievementCatalog[] = []
  const earnedIds: string[] = []
  let sawAchievementRow = false

  $('tr').each((_, tr) => {
    const $tr = $(tr)
    const rowText = trimStr($tr.text())
    if (/there are currently no achievements of this grade/i.test(rowText)) return
    if (/you have discovered\s+\d+\s+of\s+\d+\s+secret achievements/i.test(rowText)) return

    const gm = rowText.match(/Grade\s*(\d+)/i)
    if (gm && !$tr.find('strong, b').length) {
      const g = +gm[1]
      if (g >= 1 && g <= 4) grade = g
      return
    }

    const tds = $tr.find('> td')
    if (tds.length < 2) return
    const $first = $(tds[0])
    const $second = $(tds[1])
    const titleEl = $second.find('strong, b').first()
    if (!titleEl.length) return
    const title = trimStr(titleEl.text())
    if (!title || /^grade\s*\d+$/i.test(title)) return

    sawAchievementRow = true
    const secret = $second.find('img[src*="achievement-secret"]').length > 0
    const descClone = $second.clone()
    descClone.find('strong, b').remove()
    descClone.find('img').remove()
    const description = trimStr(descClone.text()) || null

    const imgs = $first.find('img').toArray()
    const completionImg = imgs.some((im) =>
      isCompletionImageInFirstCell($, im),
    )
    const $cb = $first.find('input[type="checkbox"]')
    const rowGrey = $second.hasClass('grey')
    const cbDisabled = $cb.is('[disabled]')

    // Tibia "Display Character Achievements": checkbox = show on character; `checked` is often
    // stripped when pasting. Locked / not earned = grey row + disabled checkbox.
    let earned = false
    if ($cb.length) {
      earned = !rowGrey && !cbDisabled
    } else {
      earned = completionImg
    }
    pushParsedAchievement(wiki, catalog, earnedIds, title, description, grade, secret, earned)
  })

  if (!sawAchievementRow) return null
  return { catalog, earnedIds: dedupeCompendiumAchievementIds(earnedIds), mode: 'html' }
}

/**
 * Full paste: prefers HTML tables, then structured `Achievement` blocks; anything else parses as empty.
 * HTML rows without a completion image in the first column only populate the catalog.
 */
export function parseTibiaAchievementPaste(
  raw: string,
  wiki: PublicWikiCatalog | null,
): ParsedAchievementPaste {
  const html = parseHtmlTable(raw, wiki)
  if (html?.catalog.length) return html

  return parseStructuredText(raw, wiki) ?? { catalog: [], earnedIds: [], mode: 'structured' }
}
