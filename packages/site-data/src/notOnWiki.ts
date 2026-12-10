/**
 * Entries the game has that TibiaWiki doesn't document yet, so the wiki scrape can't see them.
 * Each was first seen on Tibia Draptor's lists (name, how to get it, free flag; the free flag is
 * in `kept/freeAccount.ts`). No source gives a look type yet, and no Char Bazaar seller has them,
 * so they have no picture or holder count. Drop an entry once the wiki has its page.
 *
 * - Omega Knight (outfit, 15.40 "Banner's Return"): regular, two addons.
 * - Hell Demonosaur (mount): "Use a Demon in a Red Box.", free account.
 * - Polished Predator (title): bounty talisman upgrades.
 */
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
        "Upgraded the bounty talisman's against monsters, life leech from monsters and loot bonus effects to at least 25%, and its double bestiary progress effect to at least 50%.",
    })
}
