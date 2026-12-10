/** Catalogs for tests. */
import { METRICS, type SiteCatalog } from '@tibia100/shared/siteData'
import { indexCatalog, type Catalog } from './catalog'

/**
 * A `Catalog` from the lists and fields a test gives (entries need only what the test reads);
 * every other list is empty. Indexed by the app's own `indexCatalog`.
 */
export function testCatalog(fields: Record<string, unknown>): Catalog {
  const empty = {
    ...Object.fromEntries(METRICS.map((m) => [m, []])),
    title: [],
    storeOutfit: [],
    storeMount: [],
    charm: [],
    gemMod: [],
    questLine: [],
    subquest: [],
    event: [],
    mwc: [],
    wc: [],
    raid: [],
    updates: [],
  }
  return indexCatalog({ ...empty, ...fields } as unknown as SiteCatalog)
}
