/** Refreshes `data/tibia-wiki/v1/raids.ts` alone (build-catalog also writes it). */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fetchRaids } from '../src/raids'
import { moduleBody } from '../src/generate/writeGeneratedV1'

const raids = await fetchRaids()
const path = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-wiki', 'v1', 'raids.ts')
await writeFile(path, moduleBody(raids))
console.log(`raids.ts: ${raids.length} raids`)
