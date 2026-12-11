/**
 * The off-GitHub copy of the bazaar data: what only a slow, local-only scrape can make again.
 * `origin/data` keeps 7 commits, so a broken sync pushed a few times would leave no good copy there.
 *
 * Kept on Cloudflare, content-addressed and append-only, so a bad run can never overwrite a good one:
 *
 *   tibia-bazaar/blobs/<sha256>             each file's bytes, uploaded once
 *   tibia-bazaar/manifests/<time>.json      what each backup held: path → sha256
 *   tibia-bazaar/manifests/latest.json      the newest manifest
 *
 * Where (DATA_BACKUP_STORE):
 *  - `kv` (default): the Workers KV namespace `tibia100-backups` (KV_NAMESPACE_ID below). Values up
 *    to 25 MiB (a day's auctions are a few MB); uploads go in bulk, ~40 MB per request.
 *  - `r2`: the R2 bucket DATA_BACKUP_BUCKET (default `tibia100-backups`), once R2 is enabled on the
 *    account (`bunx wrangler r2 bucket create tibia100-backups` from apps/server-save). One call per file.
 *
 * Only `auctions/` and `state.json` are kept: `derived/`, `stats/` and `manifest.json` are rebuilt
 * from them (`bun run bazaar:derive`, `bun run bazaar:rebuild-stats`).
 *
 *   bun scripts/data-backup.ts backup                 upload what changed (run by `data:push`)
 *   bun scripts/data-backup.ts restore [MANIFEST] [DIR]
 *                                                     download a backup (default latest.json) into DIR
 *                                                     (default data/tibia-bazaar-restore), never in place
 *
 * DATA_BACKUP_DRY_RUN=1 prints the wrangler calls instead of making them.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const DATA = join(ROOT, 'data', 'tibia-bazaar')
/** Where wrangler is installed and logged in. */
const WRANGLER_CWD = join(ROOT, 'apps', 'worker')
const CACHE = join(ROOT, '.cache')
const STORE = process.env.DATA_BACKUP_STORE === 'r2' ? 'r2' : 'kv'
/** The `tibia100-backups` KV namespace (not bound to the Worker: only this script uses it). */
const KV_NAMESPACE_ID = process.env.DATA_BACKUP_KV_NAMESPACE || '5656f84a0f1d4920baf43b364e705a62'
const BUCKET = process.env.DATA_BACKUP_BUCKET || 'tibia100-backups'
const PREFIX = 'tibia-bazaar'
/** Blobs this machine already uploaded (per store), so a backup only sends what changed. */
const UPLOADED = join(CACHE, `data-backup-uploaded-${STORE}.json`)
const DRY = process.env.DATA_BACKUP_DRY_RUN === '1'
/** Raw bytes per KV bulk request: base64 makes it ~4/3 of this, under the API's 100 MB. */
const KV_BATCH_BYTES = 40 * 1024 * 1024

type Manifest = { createdAt: string; store: string; files: Record<string, string> }

function wrangler(args: string[]): Buffer {
  const cmd = ['bunx', 'wrangler', ...args, '--remote']
  if (DRY) {
    console.log(`[dry run] ${cmd.join(' ')}`)
    return Buffer.alloc(0)
  }
  const res = Bun.spawnSync(cmd, { cwd: WRANGLER_CWD, stdout: 'pipe', stderr: 'pipe' })
  if (res.exitCode !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(' ')} failed:\n${res.stderr.toString().trim()}`)
  return Buffer.from(res.stdout)
}

/** Store each `[key, file]`. */
function putFiles(items: [key: string, path: string][]): void {
  if (STORE === 'r2') {
    for (const [key, path] of items) wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', path])
    return
  }
  let batch: { key: string; value: string; base64: true }[] = []
  let bytes = 0
  const flush = () => {
    if (!batch.length) return
    const file = join(CACHE, 'data-backup-bulk.json')
    writeFileSync(file, JSON.stringify(batch))
    try {
      wrangler(['kv', 'bulk', 'put', file, '--namespace-id', KV_NAMESPACE_ID])
    } finally {
      rmSync(file, { force: true })
    }
    batch = []
    bytes = 0
  }
  for (const [key, path] of items) {
    const data = readFileSync(path)
    if (bytes + data.length > KV_BATCH_BYTES) flush()
    batch.push({ key, value: data.toString('base64'), base64: true })
    bytes += data.length
  }
  flush()
}

/** Fetch `key` into `out`. */
function getFile(key: string, out: string): void {
  if (STORE === 'r2') {
    wrangler(['r2', 'object', 'get', `${BUCKET}/${key}`, '--file', out])
    return
  }
  const data = wrangler(['kv', 'key', 'get', key, '--namespace-id', KV_NAMESPACE_ID])
  if (!DRY) writeFileSync(out, data)
}

const sha256 = (path: string) => new Bun.CryptoHasher('sha256').update(readFileSync(path)).digest('hex')

/** The files a backup keeps, relative to the data folder. */
function keptFiles(): string[] {
  const auctions = readdirSync(join(DATA, 'auctions'))
    .filter((f) => f.endsWith('.parquet'))
    .sort()
    .map((f) => `auctions/${f}`)
  return [...auctions, ...(existsSync(join(DATA, 'state.json')) ? ['state.json'] : [])]
}

function backup(): void {
  if (!existsSync(join(DATA, 'auctions'))) throw new Error(`${DATA}/auctions not found: run \`bun run data:pull\` first`)
  mkdirSync(CACHE, { recursive: true })
  const uploaded = new Set<string>(existsSync(UPLOADED) ? (JSON.parse(readFileSync(UPLOADED, 'utf8')) as string[]) : [])
  const files: Record<string, string> = {}
  const todo = new Map<string, string>()
  for (const path of keptFiles()) {
    const hash = sha256(join(DATA, path))
    files[path] = hash
    if (!uploaded.has(hash)) todo.set(hash, join(DATA, path))
  }
  putFiles([...todo].map(([hash, path]) => [`${PREFIX}/blobs/${hash}`, path]))
  if (!DRY) writeFileSync(UPLOADED, JSON.stringify([...uploaded, ...todo.keys()]))

  const manifest: Manifest = { createdAt: new Date().toISOString(), store: STORE, files }
  const tmp = join(CACHE, 'data-backup-manifest.json')
  writeFileSync(tmp, JSON.stringify(manifest, null, 1))
  const stamp = manifest.createdAt.replace(/[:.]/g, '-')
  // Blobs first, then the manifest naming them: a manifest never points at a missing blob.
  putFiles([
    [`${PREFIX}/manifests/${stamp}.json`, tmp],
    [`${PREFIX}/manifests/latest.json`, tmp],
  ])
  console.log(`backup (${STORE}): ${Object.keys(files).length} files, ${todo.size} uploaded, manifest ${stamp}.json`)
}

function restore(manifestName = 'latest.json', dir = join(ROOT, 'data', 'tibia-bazaar-restore')): void {
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(`${dir} isn't empty; restore into a new folder`)
  mkdirSync(dir, { recursive: true })
  const manifestPath = join(dir, '.backup-manifest.json')
  getFile(`${PREFIX}/manifests/${manifestName}`, manifestPath)
  if (DRY) return
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest
  for (const [path, hash] of Object.entries(manifest.files)) {
    const out = join(dir, path)
    mkdirSync(dirname(out), { recursive: true })
    getFile(`${PREFIX}/blobs/${hash}`, out)
    if (sha256(out) !== hash) throw new Error(`${path}: downloaded bytes don't match the manifest`)
  }
  console.log(`restore (${STORE}): ${Object.keys(manifest.files).length} files from ${manifest.createdAt} into ${dir}`)
  console.log('Then rebuild what the backup leaves out: bun run bazaar:derive && bun run bazaar:rebuild-stats')
}

const [command, ...args] = process.argv.slice(2)
try {
  if (command === 'backup') backup()
  else if (command === 'restore') restore(args[0], args[1])
  else {
    console.error('usage: bun scripts/data-backup.ts backup | restore [MANIFEST] [DIR]')
    process.exit(2)
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err))
  process.exit(1)
}
