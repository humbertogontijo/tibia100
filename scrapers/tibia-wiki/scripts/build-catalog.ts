import { buildWikiCatalog, toPublicCatalog } from '../src/buildCatalog'
import { loadWikiCatalogSources } from '../src/fetch/loadWikiSources'
import { writeGeneratedV1Modules } from '../src/generate/writeGeneratedV1'
import { fetchTitles } from '../src/titles'

async function main(): Promise<void> {
  console.log('[tibia-wiki] loading wiki sources …')
  const sources = await loadWikiCatalogSources()
  const titles = await fetchTitles()

  console.log('[tibia-wiki] validating catalog …')
  const catalog = toPublicCatalog(buildWikiCatalog(sources))

  await writeGeneratedV1Modules(sources, titles)

  console.log('[tibia-wiki] catalog ready', {
    achievements: catalog.achievements.length,
    outfits: catalog.outfits.length,
    quests: catalog.quests.length,
    items: catalog.items.length,
    mounts: catalog.mounts.length,
    bestiary: catalog.bestiary.length,
    bosstiary: catalog.bosstiary.length,
    titles: titles.length,
  })
}

void main().catch((err: unknown) => {
  console.error('[tibia-wiki] build failed', err)
  process.exit(1)
})
