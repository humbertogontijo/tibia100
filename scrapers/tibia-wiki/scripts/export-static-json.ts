/**
 * Export wiki catalog-lite JSON for the static SPA / GitHub Pages.
 * Writes data/wiki/catalog-lite.json at the monorepo root.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { getPublicWikiCatalogLite } from '../src/publicCatalog'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const outPath = join(root, 'data/wiki/catalog-lite.json')

const catalog = getPublicWikiCatalogLite()

const payload = {
  achievements: catalog.achievements.map((a) => ({
    slug: a.slug,
    achievementId: a.achievementId ?? null,
    name: a.name,
    grade: a.grade ?? null,
    points: a.points ?? null,
    category: a.category ?? '',
  })),
  bestiary: catalog.bestiary.map((b) => ({ slug: b.slug, name: b.name })),
  bosstiary: catalog.bosstiary.map((b) => ({ slug: b.slug, name: b.name })),
  quests: catalog.quests.map((q) => ({
    slug: q.slug,
    name: q.name,
    premium: q.premium ?? null,
    lvl: q.lvl != null ? String(q.lvl) : null,
  })),
  outfits: catalog.outfits.map((o) => ({
    name: o.name,
    male_id: o.male_id ?? null,
    female_id: o.female_id ?? null,
  })),
  mounts: catalog.mounts.map((m) => ({
    slug: m.slug,
    name: m.name,
    mount_id: m.mount_id ?? null,
    mount_client_ids: [...(m.mount_client_ids ?? [])],
  })),
}

mkdirSync(dirname(outPath), { recursive: true })
writeFileSync(outPath, JSON.stringify(payload))
console.log(
  `[wiki] wrote ${outPath} achievements=${payload.achievements.length} ` +
    `bestiary=${payload.bestiary.length} quests=${payload.quests.length}`,
)
