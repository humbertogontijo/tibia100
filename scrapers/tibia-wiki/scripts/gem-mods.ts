/** Refreshes `generated/v1/gemMods.ts` alone (build-catalog also writes it). */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fetchGemMods } from '../src/gemMods'
import { moduleBody } from '../src/generate/writeGeneratedV1'

const mods = await fetchGemMods()
const path = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'v1', 'gemMods.ts')
await writeFile(path, moduleBody(mods))
console.log(`gemMods.ts: ${mods.length} mods`)
