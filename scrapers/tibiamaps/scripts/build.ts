/**
 * Downloads TibiaMaps' floor images (github.com/tibiamaps/tibia-map-data, MIT) into
 * `data/tibiamaps/`: `bounds.json`, `floor-ZZ-map.png`, and `floor-ZZ-path.png`.
 *
 * Usage: `bun run build`
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fetchBounds, floorImageUrl } from '@tibia100/tibiamaps'

const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibiamaps')

mkdirSync(OUT, { recursive: true })
const bounds = await fetchBounds()
writeFileSync(join(OUT, 'bounds.json'), JSON.stringify(bounds))
for (const id of bounds.floorIDs) {
  for (const kind of ['map', 'path'] as const) {
    const res = await fetch(floorImageUrl(id, kind))
    if (!res.ok) throw new Error(`floor-${id}-${kind}.png: HTTP ${res.status}`)
    writeFileSync(join(OUT, `floor-${id}-${kind}.png`), new Uint8Array(await res.arrayBuffer()))
  }
}
console.log(`tibiamaps: downloaded ${bounds.floorIDs.length} floors into ${OUT}`)
