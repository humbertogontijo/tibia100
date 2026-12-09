/**
 * Locate the official Tibia client's `assets` directory (the folder holding `catalog-content.json`)
 * across macOS, Windows, and Linux, or from an explicit path / `TIBIA_CLIENT_DIR` env var.
 */
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

function defaultClientRoots(): string[] {
  const home = homedir()
  if (process.platform === 'darwin') {
    return [join(home, 'Library', 'Application Support', 'CipSoft GmbH', 'Tibia', 'packages', 'Tibia.app')]
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    return [join(localAppData, 'Tibia', 'packages', 'Tibia')]
  }
  const dataHome = process.env.XDG_DATA_HOME ?? join(home, '.local', 'share')
  return [join(dataHome, 'CipSoft GmbH', 'Tibia', 'packages', 'Tibia')]
}

function findAssetsDir(root: string): string | null {
  const candidates = [
    root,
    join(root, 'assets'),
    join(root, 'Contents', 'Resources', 'assets'),
    join(root, 'Resources', 'assets'),
    join(root, 'packages', 'Tibia.app', 'Contents', 'Resources', 'assets'),
    join(root, 'packages', 'Tibia', 'assets'),
  ]
  for (const dir of candidates) {
    if (existsSync(join(dir, 'catalog-content.json'))) return dir
  }
  return null
}

/** Read the client version from the official package's `package.json`, if present above `assetsDir`. */
export function readClientVersion(assetsDir: string): string | null {
  let dir = assetsDir
  for (let i = 0; i < 4; i++) {
    const pkg = join(dir, 'package.json')
    if (existsSync(pkg)) {
      try {
        const parsed = JSON.parse(readFileSync(pkg, 'utf8')) as { version?: unknown }
        if (typeof parsed.version === 'string' && parsed.version.length > 0) return parsed.version
      } catch {
        // ignore malformed package.json
      }
    }
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

export function resolveClientAssets(arg?: string): { assetsDir: string; version: string | null } {
  const explicit = arg ?? process.env.TIBIA_CLIENT_DIR
  const roots = explicit ? [resolve(explicit)] : defaultClientRoots()
  for (const root of roots) {
    const assetsDir = findAssetsDir(root)
    if (assetsDir) return { assetsDir, version: readClientVersion(assetsDir) }
  }
  throw new Error(
    `Could not find Tibia client assets (catalog-content.json) under: ${roots.join(', ')}. ` +
      'Pass the path to your Tibia installation (or assets folder) as an argument or set TIBIA_CLIENT_DIR.',
  )
}
