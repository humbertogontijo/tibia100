import { buildWikiCatalog, toPublicCatalog } from '../src/buildCatalog'
import { loadWikiCatalogSources } from '../src/fetch/loadWikiSources'
import { moduleBody, writeGeneratedV1Modules } from '../src/generate/writeGeneratedV1'
import { fetchTitles } from '../src/titles'
import { fetchGemMods } from '../src/gemMods'
import { fetchRaids } from '../src/raids'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

async function main(): Promise<void> {
  console.log('[tibia-wiki] loading wiki sources …')
  const sources = await loadWikiCatalogSources()
  const titles = await fetchTitles()

  console.log('[tibia-wiki] validating catalog …')
  const catalog = toPublicCatalog(buildWikiCatalog(sources))

  await writeGeneratedV1Modules(sources, titles)
  try {
    const mods = await fetchGemMods()
    await writeFile(
      join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'v1', 'gemMods.ts'),
      moduleBody(mods),
    )
  } catch (err) {
    console.warn(`[tibia-wiki] gem mods unavailable, keeping the previous list: ${String(err)}`)
  }
  try {
    const raids = await fetchRaids()
    await writeFile(join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'v1', 'raids.ts'), moduleBody(raids))
  } catch (err) {
    console.warn(`[tibia-wiki] raids unavailable, keeping the previous list: ${String(err)}`)
  }

  console.log('[tibia-wiki] catalog ready', {
    achievements: catalog.achievements.length,
    outfits: catalog.outfits.length,
    quests: catalog.quests.length,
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
