/**
 * Character titles, parsed from the "Titles" table on TibiaWiki's Cyclopedia page
 * (https://tibia.fandom.com/wiki/Cyclopedia#Titles). Titles count ×100 in the Tibia completion score.
 */

export type TitleCatalogEntry = {
  /** Stable key: the wiki anchor of the title's (male) name, lowercased alphanumerics. */
  slug: string
  name: string
  /** Female form when the title has one ("Huntsman" → "Huntress"). */
  female: string | null
  /** Permanent titles stay once earned; the rest (highest level on world, …) can be lost. */
  permanent: boolean
  description: string | null
  /** Extra notes from the wiki (how to get it), when the in-game text is vague. */
  notes: string | null
  /** Update that added it, e.g. "Summer Update 2019". */
  implemented: string | null
}

const SECTION_START = '=== Titles ==='

/** `[[Page|Text]]` → Text, `[[Page]]` → Page; drops templates like `{{Anchor|…}}` and bold/italics. */
export function stripWikiMarkup(s: string): string {
  return s
    .replace(/\{\{Anchor\|[^}]*\}\}/gi, '')
    .replace(/\{\{Yes No\|([^}]*)\}\}/gi, '$1')
    .replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s+([^\]]+)\]/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/'{2,}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function titleSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

/** Splits a wikitable row into its cells (`| a || b` and `| a` on separate lines). */
function rowCells(row: string): string[] {
  const out: string[] = []
  for (const line of row.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('|') || t.startsWith('|-') || t.startsWith('|}')) continue
    for (const cell of t.slice(1).split('||')) out.push(cell.trim())
  }
  return out
}

export function parseTitlesWikitext(wikitext: string): TitleCatalogEntry[] {
  const start = wikitext.indexOf(SECTION_START)
  if (start < 0) throw new Error('Cyclopedia wikitext has no Titles section')
  const tableStart = wikitext.indexOf('{|', start)
  const tableEnd = wikitext.indexOf('\n|}', tableStart)
  if (tableStart < 0 || tableEnd < 0) throw new Error('Titles section has no table')
  const rows = wikitext.slice(tableStart, tableEnd).split(/\n\|-[^\n]*/).slice(1)

  const titles: TitleCatalogEntry[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const cells = rowCells(row)
    if (cells.length < 3) continue
    const [nameCell, permanentCell, descCell, notesCell, implementedCell] = cells
    const forms = stripWikiMarkup(nameCell!)
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean)
    let name = forms[0]
    if (!name) continue
    // "King / Queen of Demon": the male form may only name the changed word.
    if (!name.includes(' ') && forms[1]?.includes(' ')) name = `${name} ${forms[1].split(' ').slice(1).join(' ')}`
    const slug = titleSlug(name)
    if (seen.has(slug)) continue
    seen.add(slug)
    // "Blood Moon Hunter / Huntress": the female form may only name the changed word.
    let female: string | null = forms[1] ?? null
    if (female && !female.includes(' ') && name.includes(' ')) {
      const words = name.split(' ')
      words[words.length - 1] = female
      female = words.join(' ')
    }
    const description = stripWikiMarkup(descCell ?? '') || null
    titles.push({
      slug,
      name,
      female,
      permanent: stripWikiMarkup(permanentCell ?? '').toLowerCase() === 'yes',
      description,
      notes: stripWikiMarkup(notesCell ?? '') || null,
      implemented: stripWikiMarkup(implementedCell ?? '') || null,
    })
  }
  return titles.sort((a, b) => a.name.localeCompare(b.name))
}

const CYCLOPEDIA_URL = 'https://tibia.fandom.com/api.php?action=parse&page=Cyclopedia&prop=wikitext&format=json'

export async function fetchTitles(): Promise<TitleCatalogEntry[]> {
  console.log(`[tibia-wiki] fetch ${CYCLOPEDIA_URL}`)
  const res = await fetch(CYCLOPEDIA_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'tibia100-catalog-builder' },
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`[tibia-wiki] Cyclopedia fetch failed: HTTP ${res.status}`)
  const body = (await res.json()) as { parse?: { wikitext?: { '*'?: string } } }
  const text = body.parse?.wikitext?.['*']
  if (!text) throw new Error('[tibia-wiki] Cyclopedia response has no wikitext')
  const titles = parseTitlesWikitext(text)
  console.log(`[tibia-wiki] parsed ${titles.length} titles`)
  return titles
}
