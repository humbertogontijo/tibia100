/**
 * The bazaar's Parquet files (`auctions`, `names`, `holders`; see `@tibia100/shared/siteData`), read
 * a few byte ranges at a time. One table per file and catalog version, so footers, key columns and
 * pages already fetched serve every later lookup. The reader is loaded on first use, not with the
 * app.
 */
import type { ParquetTable, RangeFetch } from '@tibia100/shared/parquetTable'
import { BAZAAR_FILES, bazaarFileName, type BazaarFile } from '@tibia100/shared/siteData'
import { assetUrl } from '../lib/paths'
import { t } from '../i18n'
import type { Catalog } from './catalog'

function rangeFetch(url: string, bytes: number): RangeFetch {
  return async (start, end) => {
    const res = await fetch(url, { headers: { Range: `bytes=${start}-${end - 1}` } })
    if (!res.ok) throw new Error(t('lookup.failed', { status: String(res.status) }))
    // A host that compressed the file in transit counts ranges in the compressed bytes: the total
    // it reports then isn't the file's, and the bytes would be wrong.
    const total = Number(res.headers.get('content-range')?.split('/')[1])
    if (res.status === 206 && total !== bytes) throw new Error(`${url}: ranges over ${total} bytes, file has ${bytes}`)
    const buf = await res.arrayBuffer()
    // A server that ignores Range answers 200 with the whole file.
    return res.status === 206 ? buf : buf.slice(start, end)
  }
}

const tables = new Map<string, Promise<ParquetTable>>()

export function bazaarTable(catalog: Catalog, file: BazaarFile): Promise<ParquetTable> {
  const id = `${catalog.version}/${file}`
  let table = tables.get(id)
  if (!table) {
    const info = catalog.files[file]
    table = import('@tibia100/shared/parquetTable').then(
      ({ ParquetTable }) => new ParquetTable(rangeFetch(assetUrl(`data/${bazaarFileName(file)}?v=${catalog.version}`), info.bytes), info),
    )
    table.catch(() => tables.delete(id))
    tables.set(id, table)
  }
  return table
}

/**
 * Fetch these files' footers now (a few KB each), so a lookup that follows starts at its key
 * column: call it where a lookup is about to happen (a search box shown, a page that will look up).
 */
export function warmBazaar(catalog: Catalog, files: readonly BazaarFile[] = BAZAAR_FILES): void {
  for (const f of files) void bazaarTable(catalog, f).then((t) => t.metadata()).catch(() => {})
}

/** The file's table, once its footer says it was built with this catalog. */
export async function checkedTable(catalog: Catalog, file: BazaarFile): Promise<ParquetTable> {
  const table = await bazaarTable(catalog, file)
  if ((await table.kv('version')) !== catalog.version) throw new Error(t('lookup.updating'))
  return table
}
