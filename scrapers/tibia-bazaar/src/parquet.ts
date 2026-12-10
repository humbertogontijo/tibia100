/**
 * Parquet files through DuckDB: every auction file (raw and processed) is one, with a fixed column
 * list so every day's file has the same schema whatever its rows hold.
 *
 * Rows go in as plain objects. A key that isn't a column is an error, never dropped: a raw file must
 * keep everything the scrape returned. A column a row leaves out is stored as NULL and left out
 * again on read, so a row reads back exactly as it was written.
 */
import { DuckDBInstance, type DuckDBConnection } from '@duckdb/node-api'
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** Column name → DuckDB type (`VARCHAR`, `INTEGER`, `BIGINT`, `BOOLEAN`, `VARCHAR[]` …). */
export type Columns = Readonly<Record<string, string>>

let connection: Promise<DuckDBConnection> | null = null

/** One in-memory DuckDB for the process. */
export function duck(): Promise<DuckDBConnection> {
  connection ??= DuckDBInstance.create(':memory:').then((db) => db.connect())
  return connection
}

const sqlString = (s: string) => `'${s.replace(/'/g, "''")}'`

/** `read_parquet` over one file or a list of files. */
export function parquetSource(paths: string | readonly string[]): string {
  const list = typeof paths === 'string' ? [paths] : paths
  return `read_parquet([${list.map(sqlString).join(', ')}])`
}

/** BIGINT comes back as `bigint`; every number we store fits a JS number. */
function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value)
  if (Array.isArray(value)) return value.map(plain)
  return value
}

/** Rows of a query, NULL columns left out. */
export async function queryRows(sql: string): Promise<Record<string, unknown>[]> {
  const result = await (await duck()).runAndReadAll(sql)
  const out: Record<string, unknown>[] = []
  for (const row of result.getRowObjectsJS()) {
    const clean: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row)) if (v !== null && v !== undefined) clean[k] = plain(v)
    out.push(clean)
  }
  return out
}

/** Every row of one Parquet file, in file order. */
export function readParquet(path: string, columns = '*'): Promise<Record<string, unknown>[]> {
  return queryRows(`SELECT ${columns} FROM ${parquetSource(path)}`)
}

/**
 * Write `rows` to `path` (zstd level 9: about a fifth smaller than the default at twice the time, still
 * well under a second a day file; 15+ takes seconds per file), replacing the file. Goes through a temporary JSON-lines file that
 * DuckDB reads with the given column types, then renames into place, so a reader never sees half a
 * file.
 */
export async function writeParquet(
  path: string,
  rows: readonly Record<string, unknown>[],
  columns: Columns,
  /** Key-value metadata stored in the file's footer (see {@link readParquetMetadata}). */
  metadata: Readonly<Record<string, string>> = {},
): Promise<void> {
  for (const row of rows) {
    for (const k of Object.keys(row)) {
      if (!(k in columns)) throw new Error(`[parquet] ${path}: no column for "${k}"`)
    }
  }
  mkdirSync(dirname(path), { recursive: true })
  const tag = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const lines = join(tmpdir(), `tibia100-${tag}.jsonl`)
  const tmp = `${path}.${tag}.tmp`
  writeFileSync(lines, rows.map((r) => `${JSON.stringify(r)}\n`).join(''))
  try {
    const cols = Object.entries(columns)
      .map(([k, t]) => `${sqlString(k)}: ${sqlString(t)}`)
      .join(', ')
    const select = rows.length
      ? `SELECT * FROM read_json(${sqlString(lines)}, format = 'newline_delimited', columns = {${cols}})`
      : // read_json can't read an empty file: an empty table with the same columns.
        `SELECT ${Object.entries(columns)
          .map(([k, t]) => `CAST(NULL AS ${t}) AS "${k}"`)
          .join(', ')} WHERE false`
    const kv = Object.entries(metadata)
    const kvOption = kv.length ? `, KV_METADATA {${kv.map(([k, v]) => `${k}: ${sqlString(v)}`).join(', ')}}` : ''
    await (await duck()).run(`COPY (${select}) TO ${sqlString(tmp)} (FORMAT parquet, COMPRESSION zstd, COMPRESSION_LEVEL 9${kvOption})`)
    renameSync(tmp, path)
  } finally {
    rmSync(lines, { force: true })
    rmSync(tmp, { force: true })
  }
}

/** Key-value metadata of each file (as {@link writeParquet} stored it), by path. */
export async function readParquetMetadata(paths: readonly string[]): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>(paths.map((p) => [p, {}]))
  if (!paths.length) return out
  const rows = await queryRows(
    `SELECT file_name, decode(key) AS key, decode(value) AS value FROM parquet_kv_metadata([${paths.map(sqlString).join(', ')}])`,
  )
  for (const r of rows) {
    const meta = out.get(String(r.file_name)) ?? {}
    meta[String(r.key)] = String(r.value)
    out.set(String(r.file_name), meta)
  }
  return out
}
