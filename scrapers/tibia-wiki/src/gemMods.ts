/**
 * Gem mods for the Fragment Workshop: every basic and supreme mod, general or for one vocation,
 * with its bonus at grades I–IV. Parsed from TibiaWiki's "Basic Mod" and "Supreme Mod" tables.
 */
import { stripWikiMarkup } from './titles'

/** `Mage`: basic mods shared by druids and sorcerers. */
export type GemModVocation = 'General' | 'Knight' | 'Paladin' | 'Druid' | 'Sorcerer' | 'Mage' | 'Monk'

export type GemModEntry = {
  /** Stable key: kind, vocation and name, lowercased alphanumerics. */
  slug: string
  name: string
  kind: 'basic' | 'supreme'
  vocation: GemModVocation
  /** The bonus at grades I, II, III and IV, as the wiki writes it ("+1.1%", "-900s / +0.33%"). */
  grades: [string, string, string, string]
}

const PAGES = { basic: 'Basic_Mod', supreme: 'Supreme_Mod' } as const

/** "== Knights ==" → Knight. */
const SECTION_VOCATION: Record<string, GemModVocation> = {
  General: 'General',
  Knights: 'Knight',
  Paladins: 'Paladin',
  Druids: 'Druid',
  Sorcerers: 'Sorcerer',
  Mages: 'Mage',
  Monks: 'Monk',
}

export function parseGemMods(kind: GemModEntry['kind'], wikitext: string): GemModEntry[] {
  const out: GemModEntry[] = []
  const seen = new Set<string>()
  // Split on level-2 headings; each section holds one table.
  const parts = wikitext.split(/^==\s*([^=]+?)\s*==\s*$/m)
  for (let i = 1; i < parts.length; i += 2) {
    const vocation = SECTION_VOCATION[parts[i]!.trim()]
    if (!vocation) continue
    for (const row of parts[i + 1]!.split(/^\|-\s*$/m)) {
      const line = row.trim()
      if (!line.startsWith('|') || line.startsWith('|}') || line.startsWith('{|')) continue
      const cells = line.replace(/^\|\s*/, '').split('||').map((c) => stripWikiMarkup(c))
      if (cells.length < 5) continue
      const name = cells[0]!
      if (!name) continue
      let slug = `${kind}${vocation}${name}`.toLowerCase().replace(/[^a-z0-9]/g, '')
      // The general table lists some pairs twice in either order; keep both, keyed apart.
      while (seen.has(slug)) slug += 'x'
      seen.add(slug)
      out.push({ slug, name, kind, vocation, grades: [cells[1]!, cells[2]!, cells[3]!, cells[4]!] })
    }
  }
  return out
}

export async function fetchGemMods(): Promise<GemModEntry[]> {
  const out: GemModEntry[] = []
  for (const [kind, page] of Object.entries(PAGES) as [GemModEntry['kind'], string][]) {
    const res = await fetch(`https://tibia.fandom.com/api.php?action=parse&page=${page}&prop=wikitext&format=json&redirects=1`, {
      headers: { Accept: 'application/json', 'User-Agent': 'tibia100-catalog-builder' },
      signal: AbortSignal.timeout(60_000),
    })
    if (!res.ok) throw new Error(`${page}: HTTP ${res.status}`)
    const body = (await res.json()) as { parse?: { wikitext?: { '*'?: string } } }
    const text = body.parse?.wikitext?.['*']
    if (!text) throw new Error(`${page}: no wikitext`)
    const mods = parseGemMods(kind, text)
    if (!mods.length) throw new Error(`${page}: no mods parsed (the page changed shape)`)
    out.push(...mods)
  }
  return out
}
