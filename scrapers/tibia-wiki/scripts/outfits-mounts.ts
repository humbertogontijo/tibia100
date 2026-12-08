/**
 * Refetch only outfits and mounts from TibiaWiki and rewrite their generated modules (the full
 * `build-catalog` takes several minutes). Usage: `bun run outfits-mounts`.
 */
import { writeGeneratedV1Modules } from '../src/generate/writeGeneratedV1'

async function expand(resource: 'outfits' | 'mounts'): Promise<unknown> {
  const res = await fetch(`https://tibiawiki.dev/api/${resource}?expand=true`, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`${resource}: HTTP ${res.status}`)
  return res.json()
}

const [outfits, mounts] = await Promise.all([expand('outfits'), expand('mounts')])
// Empty slices keep the other modules as they are.
await writeGeneratedV1Modules(
  { achievements: [], outfits, mounts, quests: [], items: [], updates: [], bestiary: [], bosstiary: [] },
  [],
)
