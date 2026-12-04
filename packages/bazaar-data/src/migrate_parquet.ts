import { existsSync, readdirSync, unlinkSync } from 'node:fs'
import { rowToAuctionFact } from './models.ts'
import { FACTS_DIR, factsParquetPartitionPath } from './paths.ts'
import { writeFacts } from './store.ts'

export async function migrateParquet(): Promise<{ partitions: number; rows: number }> {
  let hyparquet: {
    asyncBufferFromFile: (path: string) => Promise<unknown>
    parquetReadObjects: (opts: {
      file: unknown
      compressors?: unknown
    }) => Promise<Record<string, unknown>[]>
  }
  let compressors: unknown
  try {
    hyparquet = (await import('hyparquet')) as typeof hyparquet
    ;({ compressors } = (await import('hyparquet-compressors')) as { compressors: unknown })
  } catch {
    throw new Error(
      'migrate-parquet requires hyparquet + hyparquet-compressors (ZSTD parquet)',
    )
  }

  if (!existsSync(FACTS_DIR)) {
    console.log('[migrate] no facts directory')
    return { partitions: 0, rows: 0 }
  }

  let partitions = 0
  let rows = 0

  const dateDirs = readdirSync(FACTS_DIR).filter((d) => d.startsWith('date=')).sort()
  for (const dateDir of dateDirs) {
    const endDate = dateDir.replace(/^date=/, '')
    const parquetPath = factsParquetPartitionPath(endDate)
    if (!existsSync(parquetPath)) continue

    const file = await hyparquet.asyncBufferFromFile(parquetPath)
    const rawRows = await hyparquet.parquetReadObjects({ file, compressors })
    const facts = rawRows.map((r) => rowToAuctionFact(r))
    writeFacts(facts)
    unlinkSync(parquetPath)
    partitions += 1
    rows += facts.length
    console.log(`[migrate] ${endDate}: ${facts.length} rows → auctions.jsonl.gz (removed parquet)`)
  }

  return { partitions, rows }
}