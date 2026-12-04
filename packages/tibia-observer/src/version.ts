import { EXTENSION_TAG_PREFIX, type ExtensionUpdate } from './protocol'

/** Compare dotted numeric versions: >0 when a is newer. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d
  }
  return 0
}

type GithubRelease = {
  tag_name: string
  draft: boolean
  prerelease: boolean
  html_url: string
  assets: { name: string; browser_download_url: string }[]
}

/** The newest published extension release in a GitHub `/releases` listing, if newer than `current`. */
export function newerRelease(releases: unknown, current: string): ExtensionUpdate | null {
  if (!Array.isArray(releases)) return null
  let best: { version: string; r: GithubRelease } | null = null
  for (const r of releases as GithubRelease[]) {
    if (r?.draft || r?.prerelease || typeof r?.tag_name !== 'string' || !r.tag_name.startsWith(EXTENSION_TAG_PREFIX)) continue
    const version = r.tag_name.slice(EXTENSION_TAG_PREFIX.length)
    if (!best || compareVersions(version, best.version) > 0) best = { version, r }
  }
  if (!best || compareVersions(best.version, current) <= 0) return null
  const asset = (ext: string) => best!.r.assets?.find((a) => a.name.endsWith(ext))?.browser_download_url ?? null
  return { version: best.version, url: best.r.html_url, zipUrl: asset('.zip'), xpiUrl: asset('.xpi') }
}
