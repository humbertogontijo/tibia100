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
  | 'updates'

export type TibiaWikiRawSources = {
  achievements: unknown
  outfits: unknown
  mounts: unknown
  quests: unknown
  items: unknown
  creatures: unknown
  updates: unknown
}

export function tibiaWikiApiBase(): string {
  const raw = process.env.TIBIA_WIKI_API_BASE?.trim()
  return (raw && raw.replace(/\/$/, '')) || DEFAULT_TIBIA_WIKI_API_BASE
}

/** GET with the API's rate limit honoured: on 429 it waits as told and retries. */
async function fetchWithRetry(url: string, label: string): Promise<Response> {
  console.log(`[tibia-wiki] fetch ${url}`)
  let res: Response
  for (let attempt = 1; ; attempt++) {
    res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(DEFAULT_FETCH_TIMEOUT_MS),
    })
    if (res.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) return res
    // The API rate-limits bursts and says how long to wait.
    const waitS = Math.max(1, Number(res.headers.get('retry-after')) || 10)
    console.log(`[tibia-wiki] 429 on ${label}, retrying in ${String(waitS)}s`)
    await res.body?.cancel()
    await Bun.sleep(waitS * 1000)
  }
}

async function fetchExpandJson(resource: TibiaWikiExpandResource): Promise<unknown> {
  const url = `${tibiaWikiApiBase()}/${resource}?expand=true`
  const res = await fetchWithRetry(url, resource)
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

const QUEST_LOG_CATEGORY_URL =
  'https://tibia.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Quests_in_In-Game_Quest_Log&cmnamespace=0&cmlimit=500&format=json'

/** Titles in TibiaWiki's "Quests in In-Game Quest Log" category: the quest lines the bazaar lists. */
async function fetchQuestLogTitles(): Promise<string[]> {
  const titles: string[] = []
  let cont = ''
  do {
    const res = await fetch(`${QUEST_LOG_CATEGORY_URL}${cont}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'tibia100-catalog-builder' },
      signal: AbortSignal.timeout(60_000),
    })
    if (!res.ok) throw new Error(`quest log category: HTTP ${res.status}`)
    const body = (await res.json()) as {
      query?: { categorymembers?: { title: string }[] }
      continue?: { cmcontinue?: string }
    }
    for (const m of body.query?.categorymembers ?? []) titles.push(m.title)
    cont = body.continue?.cmcontinue ? `&cmcontinue=${encodeURIComponent(body.continue.cmcontinue)}` : ''
  } while (cont)
  return titles
}

/**
 * The API's quest list leaves out pages without a location category, as new quest pages often are
 * (I Smell a Rat Quest, winter 2026). Adds the quest-log pages it skipped, fetched one by one;
 * subpages (`…/Spoiler`) are not quests. On any failure the list is kept as it came.
 */
async function withQuestLogPages(quests: unknown): Promise<unknown> {
  if (!Array.isArray(quests) || quests.length === 0) return quests
  const have = new Set(quests.map((q) => String((q as { name?: unknown })?.name ?? '').trim().toLowerCase()))
  let titles: string[]
  try {
    titles = await fetchQuestLogTitles()
  } catch (err) {
    console.warn(`[tibia-wiki] quest log category unavailable, keeping the API's quest list: ${String(err)}`)
    return quests
  }
  const out = [...quests]
  for (const title of titles) {
    if (title.includes('/')) continue
    const name = title.replace(/ Quest$/, '')
    if (have.has(title.toLowerCase()) || have.has(name.toLowerCase())) continue
    const res = await fetchWithRetry(`${tibiaWikiApiBase()}/quests/${encodeURIComponent(title)}`, title)
    if (!res.ok) {
      console.warn(`[tibia-wiki] quest log page ${title}: HTTP ${res.status}, skipped`)
      await res.body?.cancel()
      continue
    }
    const page: unknown = await res.json()
    if (page && typeof page === 'object' && (page as { templateType?: unknown }).templateType === 'Quest') {
      out.push(page)
      console.log(`[tibia-wiki] added quest log page missing from the quest list: ${title}`)
    }
  }
  return out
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
    'updates',
  ]
  // One at a time: parallel requests trip the API's rate limit.
  const out: Record<string, unknown> = {}
  for (const resource of resources) out[resource] = await fetchExpandJson(resource)
  out.quests = await withQuestLogPages(out.quests)
  return out as TibiaWikiRawSources
}
