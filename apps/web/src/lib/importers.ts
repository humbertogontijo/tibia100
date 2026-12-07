import { entryWikiName, normalizeLookup, type Catalog, type Metric } from '../data/catalog'

// ---- tibia.com "Edit Character" page → earned achievements ------------------------------

export type AchievementPageResult = {
  earned: string[]
  /** Achievements listed on the page (earned + locked). */
  listed: number
  character?: { name: string; world?: string; sex?: 'male' | 'female' }
}

export class PlainTextPasteError extends Error {}

const GREY = /(^|\s)grey(\s|$)|color:\s*(grey|gray|#808080|#888|rgb\(\s*128,\s*128,\s*128\s*\))/i

function isGreyRow(el: Element | null): boolean {
  for (let n: Element | null = el; n && n.tagName !== 'TR'; n = n.parentElement) {
    if (GREY.test(n.getAttribute('class') ?? '') || GREY.test(n.getAttribute('style') ?? '')) return true
  }
  const tr = el?.closest('tr')
  if (!tr) return false
  return [...tr.querySelectorAll('td')].some(
    (td) => GREY.test(td.getAttribute('class') ?? '') || GREY.test(td.getAttribute('style') ?? ''),
  )
}

/**
 * Parse the "Display Character Achievements" section of a character's edit page on tibia.com.
 * Each achievement row carries a checkbox whose value is the achievement id; achievements the
 * character has not earned are rendered disabled and greyed out.
 */
export function parseAchievementPage(html: string, catalog: Catalog): AchievementPageResult {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const earned = new Set<string>()
  let listed = 0

  const boxes = [...doc.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((b) =>
    /^\d+$/.test(b.getAttribute('value') ?? ''),
  )
  if (boxes.length) {
    for (const box of boxes) {
      listed++
      const locked = box.hasAttribute('disabled') || isGreyRow(box.closest('tr')?.querySelector('td + td') ?? null)
      if (!locked) earned.add(box.getAttribute('value')!)
    }
  } else {
    // No form controls survived the copy: fall back to bold titles + grey styling.
    for (const b of doc.querySelectorAll('tr td b, tr td strong')) {
      const id = catalog.byName.achievement.get(normalizeLookup(b.textContent ?? ''))
      if (!id) continue
      listed++
      if (!isGreyRow(b.parentElement)) earned.add(id)
    }
  }

  const text = (doc.body?.textContent ?? '').replace(/\s+/g, ' ')
  const m = text.match(/Name:\s*(.+?)\s+World:\s*([A-Za-z]+)\s+Sex:\s*(male|female)/i)
  return {
    earned: [...earned],
    listed,
    character: m ? { name: m[1]!.trim(), world: m[2], sex: m[3]!.toLowerCase() as 'male' | 'female' } : undefined,
  }
}

/**
 * Plain text copied from the achievements list on tibia.com. It can't be imported as a list of
 * names: it also lists every non-secret achievement the character has NOT earned (those are only
 * greyed out, which plain text loses).
 */
export function isTibiaAchievementPageText(text: string): boolean {
  return /Tibia (Secret )?Achievement|Display Character Achievements|secret achievements!/i.test(text)
}

/** Pick the most useful representation from a paste event. */
export function htmlFromClipboard(data: DataTransfer): string {
  const html = data.getData('text/html')
  if (html && /<(table|tr|input)/i.test(html)) return html
  const text = data.getData('text/plain')
  // Page source pasted as text (Ctrl+U → copy) is HTML too.
  if (/<input[^>]+achievementlist/i.test(text) || /<tr[\s>]/i.test(text)) return text
  if (/grade\s*1|display character achievements|achievement/i.test(text)) {
    throw new PlainTextPasteError('plain-text')
  }
  return html || text
}

// ---- free-text list → catalog keys -------------------------------------------------------

export type ListMatch = { line: string; key: string; name: string; fuzzy: boolean }
export type ListParseResult = { matches: ListMatch[]; unmatched: string[] }

function levenshtein(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      rowMin = Math.min(rowMin, cur[j]!)
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[b.length]!
}

/**
 * Split pasted text into names (lines, commas, semicolons, bullets) and resolve each to a
 * catalog key: exact name, then unique prefix, then a close typo.
 */
export function parseNameList(text: string, catalog: Catalog, metric: Metric): ListParseResult {
  const byName = catalog.byName[metric]
  const entries = catalog[metric] as { key: string; name: string; wiki?: string }[]
  const nameOf = new Map(entries.map((e) => [e.key, e.name]))
  const normEntries = entries.map((e) => [normalizeLookup(entryWikiName(e)), e.key] as const)

  const tokens = text
    .split(/[\n,;|•·]+/)
    .map((s) => s.replace(/^\s*[-*\d.)]+\s+/, '').replace(/\s+x?\d+$/i, '').trim())
    .filter((s) => s.length > 1)

  const matches: ListMatch[] = []
  const unmatched: string[] = []
  const seen = new Set<string>()
  for (const line of tokens) {
    const norm = normalizeLookup(line)
    if (!norm) continue
    let key = byName.get(norm)
    let fuzzy = false
    if (!key) {
      const prefix = normEntries.filter(([n]) => n.startsWith(norm))
      if (prefix.length === 1) key = prefix[0]![1]
    }
    if (!key && norm.length >= 5) {
      let best: [number, string] | null = null
      for (const [n, k] of normEntries) {
        const d = levenshtein(norm, n, 2)
        if (d <= 2 && (!best || d < best[0])) best = [d, k]
      }
      if (best) {
        key = best[1]
        fuzzy = true
      }
    }
    if (!key) {
      unmatched.push(line)
      continue
    }
    if (seen.has(key)) continue
    seen.add(key)
    matches.push({ line, key, name: nameOf.get(key) ?? key, fuzzy })
  }
  return { matches, unmatched }
}
