/** TibiaWiki markup → the plain text the catalog shows. */

/** Strip TibiaWiki markup to plain text: `[[A|B]]`→B, `[[A]]`→A, templates/html removed. */
export function wikiText(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const text = raw
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/\[https?:\/\/\S+\s([^\]]*)\]/g, '$1')
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text || undefined
}

/** Places a wiki `location` links to, in order: "[[Tiquanda]] around …, [[Banuta#Deeper|Deeper Banuta]]" →
 * ["Tiquanda", "Banuta"]. Groups creatures that share a hunting area. */
export function wikiPlaces(raw: string | null | undefined, max = 4): string[] | undefined {
  if (!raw) return undefined
  const out: string[] = []
  for (const m of raw.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const place = m[1]!.trim()
    if (place && !/^(File|Category|Image):/i.test(place) && !out.includes(place)) out.push(place)
    if (out.length >= max) break
  }
  return out.length ? out : undefined
}

/**
 * Where a creature shows up in raids, from its wiki `location`: the places linked in the sentences
 * that mention a raid ("Also [[Ankrahmun Raids|raids]] desert north of [[Ankrahmun]]." →
 * ["Ankrahmun"]), or every place it links when those sentences link none ("First floor of
 * [[Vampire Crypts]], only as a raid boss."). A "<Town> Raids" page counts as the town.
 * Undefined when the location never mentions a raid.
 */
export function raidPlaces(raw: string | null | undefined): string[] | undefined {
  if (!raw || !RAID.test(raw)) return undefined
  const sentences = raw.split(/\n+|(?<=[.!?])\s+/).filter((s) => RAID.test(s))
  const places = (text: string) =>
    (wikiPlaces(text, 12) ?? [])
      .map((p) => p.replace(/\s+Raids?$/i, '').trim())
      .filter((p) => p && !/^raids?$/i.test(p))
  const found = [...new Set(sentences.flatMap(places))]
  const out = found.length ? found : [...new Set(places(raw))]
  return out.length ? out : undefined
}
const RAID = /\braid(?:s|ed|ing)?\b/i

/**
 * A wiki "how to get" field as one line: plain text, without the account type it leads with
 * ("[[Premium Account]], see [[Afflicted Outfits Quest]]." → "See Afflicted Outfits Quest.").
 * Undefined when that's all it says.
 */
export function howText(raw: string | null | undefined): string | undefined {
  const text = wikiText(raw)?.replace(/^(?:Free|Premium) Account\b[\s,.;:]*/i, '')
  return text ? text[0]!.toUpperCase() + text.slice(1) : undefined
}

/** An outfit's "how to get": the outfit's line, and the addons' when they differ. */
export function outfitHow(o: { obtain?: string | null; addons_obtain?: string | null }): { how?: string } {
  const outfit = howText(o.obtain)
  const addons = howText(o.addons_obtain)
  const how = addons && addons !== outfit ? (outfit ? `${outfit} Addons: ${addons}` : `Addons: ${addons}`) : outfit
  return how ? { how } : {}
}

/** Matches auction title names to the wiki's: the game spells a few differently
 * ("Beastrider" vs. the wiki's "Beaststrider", "Armourer" vs. "Armorer"). */
export function titleLookupKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/beastrider/g, 'beaststrider')
    .replace(/armourer/g, 'armorer')
    .replace(/[^a-z0-9]/g, '')
}

/** A bazaar quest line key as a name, when the wiki has no page for it: `the_ice_islands` → "The Ice Islands". */
export const titleCaseQuest = (key: string) =>
  key
    .split('__')
    .map((part) =>
      part
        .split('_')
        .filter(Boolean)
        .map((w, i) =>
          i > 0 && ['of', 'the', 'a', 'an', 'in', 'and', 'to'].includes(w)
            ? w
            : w[0]!.toUpperCase() + w.slice(1),
        )
        .join(' '),
    )
    .join(' - ')
