/**
 * Raids from TibiaWiki's "<Area> Raids" pages (Category:Raids): one entry per raid section, with
 * the subarea it happens in, the broadcast messages and the creatures it brings.
 *
 * Observer names a raid only by its first broadcast (`/Raids/RaidTypeInformation` → `startMessage`),
 * so `messages` is what ties one of its raids to an entry here.
 */
import { stripWikiMarkup } from './titles'

export type WikiRaid = {
  /** Stable key: area and section name, lowercased alphanumerics. */
  slug: string
  /** The section heading ("Orshabaal Raid near Edron"). */
  name: string
  /** The page's area, as Observer names it ("Edron", "Southern Darama"). */
  area: string
  /** The Observer subarea it happens in, when the wiki says ("Edron Surroundings"). */
  subarea: string | null
  /** The broadcasts, in order; empty for an unannounced raid. */
  messages: string[]
  /** Wiki page names of the creatures it brings ("Orshabaal", "Monk (Creature)"). */
  creatures: string[]
  /**
   * The event it only happens during, when the wiki says ("… every year since 2008 for
   * [[Halloween]]", "… happened during [[Tibia's 10th Anniversary]]").
   */
  event: string | null
}

const CATEGORY_URL =
  'https://tibia.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Raids&cmnamespace=0&cmlimit=500&format=json'
const HEADERS = { Accept: 'application/json', 'User-Agent': 'tibia100-catalog-builder' }

/** "Edron Surroundings (not announced)", "Venore Southern Swamp.", "[[Ashta'daramai]] …" → the name. */
export function cleanSubarea(raw: string): string | null {
  const s = stripWikiMarkup(raw.replace(/\(.*$/, '')).replace(/[.\s]+$/, '').trim()
  return s || null
}

/** Template parameters split on top-level `|` (links and nested templates keep theirs). */
function params(body: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2)
    if (two === '[[' || two === '{{') {
      depth++
      cur += two
      i++
    } else if ((two === ']]' || two === '}}') && depth > 0) {
      depth--
      cur += two
      i++
    } else if (body[i] === '|' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += body[i]
  }
  out.push(cur)
  return out
}

/** Every `{{Name|…}}` in `text`, as its parameters (without the name). */
function templates(text: string, name: RegExp): string[][] {
  const out: string[][] = []
  const re = new RegExp(`\\{\\{\\s*(?:Template:)?${name.source}\\s*`, 'gi')
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let depth = 1
    let i = re.lastIndex
    for (; i < text.length && depth > 0; i++) {
      if (text.startsWith('{{', i)) {
        depth++
        i++
      } else if (text.startsWith('}}', i)) {
        depth--
        if (depth === 0) break
        i++
      }
    }
    const body = text.slice(re.lastIndex, i).replace(/^\|/, '')
    out.push(params(body))
    re.lastIndex = i + 2
  }
  return out
}

const TIME = /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/
/** A named template parameter (`type=CompactBox2`, `notes2=…`): not a message or a creature. */
const NAMED = /^\s*\w+\s*=/
/** "for [[Halloween]]", "during [[Tibia's 15th Anniversary]]". */
const EVENT = /\b(?:for|during)\s+(?:the\s+)?\[\[([^\]|#]+)/i

/** The event a raid section says it belongs to, from its prose (templates left out). */
export function raidEvent(body: string): string | null {
  const prose = body.replace(/\{\{[\s\S]*?\}\}/g, '')
  return EVENT.exec(prose)?.[1]?.trim() || null
}

export function parseRaidPage(title: string, wikitext: string): WikiRaid[] {
  const area = title.replace(/\s+Raids$/i, '').trim()
  const out: WikiRaid[] = []
  const parts = wikitext.split(/^===\s*(.+?)\s*===\s*$/m)
  for (let i = 1; i < parts.length; i += 2) {
    const name = stripWikiMarkup(parts[i]!)
    const body = parts[i + 1] ?? ''
    const sub = /^Subarea:\s*(.+)$/m.exec(body)
    const messages = templates(body, /Raid Message/)
      .flatMap((p) => p)
      .filter((p) => !TIME.test(p) && !NAMED.test(p))
      .map((p) => stripWikiMarkup(p))
      .filter(Boolean)
    const creatures = templates(body, /CreatureList/)
      .flatMap((p) => p)
      .filter((p) => !NAMED.test(p))
      .map((p) => stripWikiMarkup(p))
      .filter(Boolean)
    if (!creatures.length) continue
    out.push({
      slug: `${area}${name}`.toLowerCase().replace(/[^a-z0-9]/g, ''),
      name,
      area,
      subarea: sub ? cleanSubarea(sub[1]!) : null,
      messages,
      creatures: [...new Set(creatures)],
      event: raidEvent(body),
    })
  }
  return out
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

export async function fetchRaids(): Promise<WikiRaid[]> {
  const cat = (await getJson(CATEGORY_URL)) as { query?: { categorymembers?: { title: string }[] } }
  // "<Area> Raids" only (not "Tibia's 15th Anniversary/Raids").
  const pages = (cat.query?.categorymembers ?? []).map((m) => m.title).filter((t) => /^[^/]+ Raids$/.test(t))
  if (!pages.length) throw new Error('Category:Raids: no pages')
  const out: WikiRaid[] = []
  for (const page of pages) {
    const url = `https://tibia.fandom.com/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&redirects=1`
    const body = (await getJson(url)) as { parse?: { wikitext?: { '*'?: string } } }
    const text = body.parse?.wikitext?.['*']
    if (!text) throw new Error(`${page}: no wikitext`)
    out.push(...parseRaidPage(page, text))
  }
  if (out.length < 50) throw new Error(`raids: only ${out.length} parsed (the pages changed shape)`)
  return out
}
