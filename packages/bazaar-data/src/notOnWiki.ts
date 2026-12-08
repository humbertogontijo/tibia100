/**
 * Entries the game has that TibiaWiki doesn't document yet, so the wiki scrape can't see them.
 * Each one is from Tibia Draptor's public lists (name, how to get it, free flag), and the build
 * joins its Draptor id by name as usual. Neither source gives a look type yet, and no Char Bazaar
 * seller has them, so they have no picture or holder count. Drop an entry once the wiki has its page.
 * `draptorOnly` lists in the build output any other Draptor entry the catalog lacks.
 *
 * - Omega Knight (outfit, 15.40 "Banner's Return"): regular, two addons (Draptor outfit 136).
 * - Hell Demonosaur (mount): "Use a Demon in a Red Box.", free account (Draptor mount 245).
 * - Polished Predator (title): bounty talisman upgrades (Draptor title 107).
 */
import draptor from '../../../scrapers/game-ids/generated/draptor.json'
import type { SiteCatalog } from '@tibia100/shared/siteData'

type Lists = Pick<SiteCatalog, 'outfit' | 'mount' | 'title' | 'storeOutfit' | 'storeMount'>

export function addNotOnWiki(cat: Lists): void {
  const has = (list: { name: string }[], name: string) => list.some((e) => e.name === name)
  if (!has(cat.outfit, 'Omega Knight'))
    cat.outfit.push({ key: 'omega_knight', name: 'Omega Knight', holders: null, male: null, female: null, type: 'Quest', addons: [0, 0, 0] })
  if (!has(cat.mount, 'Hell Demonosaur'))
    cat.mount.push({ key: 'hell_demonosaur', name: 'Hell Demonosaur', holders: null, ids: [], how: 'Use a Demon in a Red Box.' })
  if (!has(cat.title, 'Polished Predator'))
    cat.title.push({
      key: 'polishedpredator',
      name: 'Polished Predator',
      holders: null,
      permanent: false,
      description:
        "Upgraded the bounty talisman's against creatures, life leech from creatures and loot bonus effects to at least 25%, and its double bestiary progress effect to at least 50%.",
    })
}

/** Draptor's outfits, mounts and titles no catalog entry got the id of (see `assignGameIds`, which
 * joins by name with Draptor's spellings): new content to add here or wait for on the wiki. Store
 * ones are checked against the store lists. Run after the ids are assigned. */
export function draptorOnly(cat: Lists): Record<string, string[]> {
  const ids = (...lists: { did?: number }[][]) => new Set(lists.flat().map((e) => e.did))
  const out: Record<string, string[]> = {}
  const check = (section: string, rows: { id: number; name: string }[], known: Set<number | undefined>) => {
    const missing = rows.filter((r) => !known.has(r.id)).map((r) => r.name)
    if (missing.length) out[section] = missing
  }
  check('outfits', draptor.outfits, ids(cat.outfit, cat.storeOutfit))
  check('mounts', draptor.mounts, ids(cat.mount, cat.storeMount))
  check('titles', draptor.titles, ids(cat.title))
  return out
}
