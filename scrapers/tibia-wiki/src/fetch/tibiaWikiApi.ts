const DEFAULT_TIBIA_WIKI_API_BASE = 'https://tibiawiki.dev/api'
const DEFAULT_FETCH_TIMEOUT_MS = 300_000
const MAX_RATE_LIMIT_RETRIES = 6

export type TibiaWikiExpandResource =
  | 'achievements'
  | 'outfits'
  | 'mounts'
  | 'quests'
  | 'items'
  | 'creatures'

export type TibiaWikiRawSources = {
  achievements: unknown
  outfits: unknown
  mounts: unknown
  quests: unknown
  items: unknown
  creatures: unknown
}

export function tibiaWikiApiBase(): string {
  const raw = process.env.TIBIA_WIKI_API_BASE?.trim()
  return (raw && raw.replace(/\/$/, '')) || DEFAULT_TIBIA_WIKI_API_BASE
}

async function fetchExpandJson(resource: TibiaWikiExpandResource): Promise<unknown> {
  const base = tibiaWikiApiBase()
  const url = `${base}/${resource}?expand=true`
  console.log(`[tibia-wiki] fetch ${url}`)
  let res: Response
  for (let attempt = 1; ; attempt++) {
    res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS),
    })
    if (res.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) break
    // The API rate-limits bursts and says how long to wait.
    const waitS = Math.max(1, Number(res.headers.get('retry-after')) || 10)
    console.log(`[tibia-wiki] 429 on ${resource}, retrying in ${String(waitS)}s`)
    await res.body?.cancel()
    await Bun.sleep(waitS * 1000)
  }
  if (res.status === 413) {
    // The API caps `expand` at a page count (items outgrew it). An empty slice tells
    // writeGeneratedV1Modules to keep the previously generated module.
    const body = await res.text()
    console.warn(`[tibia-wiki] ${resource} too large to expand, keeping previous data: ${body}`)
    return []
  }
  if (!res.ok) {
    throw new Error(`[tibia-wiki] fetch failed ${url} -> ${res.status}`)
  }
  const data: unknown = await res.json()
  if (!Array.isArray(data)) {
    throw new Error(`[tibia-wiki] expected JSON array from ${url}`)
  }
  console.log(`[tibia-wiki] fetched ${resource}: ${String(data.length)} rows`)
  return data
}

/** Pull expanded JSON arrays from TibiaWiki API (`?expand=true`). */
export async function fetchTibiaWikiRawSources(): Promise<TibiaWikiRawSources> {
  const resources: TibiaWikiExpandResource[] = [
    'achievements',
    'outfits',
    'mounts',
    'quests',
    'items',
    'creatures',
  ]
  // One at a time: parallel requests trip the API's rate limit.
  const out: Record<string, unknown> = {}
  for (const resource of resources) out[resource] = await fetchExpandJson(resource)
  return out as TibiaWikiRawSources
}
