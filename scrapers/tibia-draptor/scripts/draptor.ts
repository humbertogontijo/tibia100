/**
 * Tibia Draptor's own ids (tibiadraptor.com), so its character files can be read and written by
 * id. Draptor numbers every list itself (Toad is 1, not race 262), and its lists are public.
 * The build joins these to the catalog by name once (see `packages/bazaar-data/src/gameIds.ts`),
 * so imports don't guess.
 *
 * Usage: `bun run draptor`. Run it when Draptor adds content (new creatures, mounts, …).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { wikiEvents } from '@tibia100/tibia-wiki/events'

const OUT = join(import.meta.dir, '..', '..', '..', 'data', 'tibia-draptor', 'draptor.json')
/** Draptor's endpoint → its section name in character files. */
const LISTS = {
  achievements: 'achievements',
  bestiary: 'bestiary',
  bosstiary: 'bosstiary',
  charms: 'charms',
  mounts: 'mounts',
  outfits: 'outfits',
  quests: 'quests',
  titles: 'titles',
} as const
const PAGE = 500

type Row = { id: number; name: string } & Record<string, unknown>
/** `free: true` when a free account can get it (Draptor's flag; absent means Premium only). */
const free = (yes: boolean) => (yes ? { free: true } : {})
/**
 * Fields kept beyond id and name: charms are catalogued from Draptor (type, cost per stage); the
 * others keep the flags the score needs that the wiki lacks: whether a free account can get it,
 * whether it's sold in the Store, a quest's quest line, and achievements that exclude each other.
 */
const KEEP: Record<string, (r: Record<string, unknown>) => Record<string, unknown>> = {
  charms: (r) => ({ type: r.type, costs: (r.stages as { cost: number }[]).map((s) => s.cost) }),
  // `exclusive`: achievements Draptor says can't be held together with this one (names). We model
  // these as quest choices (`apps/web/src/lib/questChoices.ts`); a test checks we cover them.
  achievements: (r) => ({
    ...free(r.free_account_available === true),
    ...(Array.isArray(r.related_achievements) && r.related_achievements.length ? { exclusive: r.related_achievements } : {}),
  }),
  bestiary: (r) => free(r.is_premium === 0),
  bosstiary: (r) => free(r.free_account_available === true),
  mounts: (r) => ({ ...free(r.free_account_available === true), ...(r.bought_in_store === 1 ? { store: true } : {}) }),
  outfits: (r) => (r.bought_in_store === 1 ? { store: true } : {}),
  // The quest line (quest log entry) a quest belongs to; chest quests have none.
  quests: (r) => (typeof r.questlog_name === 'string' && r.questlog_name.trim() ? { line: r.questlog_name.trim() } : {}),
}

async function list(endpoint: string): Promise<Row[]> {
  const out: Row[] = []
  for (let page = 1; ; page++) {
    const res = await fetch(`https://tibiadraptor.com/api/v1/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ page, elementsToShow: PAGE }),
    })
    if (!res.ok) throw new Error(`${endpoint} page ${page}: HTTP ${res.status}`)
    const body = (await res.json()) as { data: ({ id: number; name: string } & Record<string, unknown>)[]; meta?: { last_page?: number } }
    for (const r of body.data) out.push({ id: r.id, name: r.name.trim(), ...KEEP[endpoint]?.(r) })
    if (!body.meta?.last_page || page >= body.meta.last_page) break
    await Bun.sleep(500)
  }
  return out.sort((a, b) => a.id - b.id)
}

const result: Record<string, Row[]> = {}
for (const [endpoint, section] of Object.entries(LISTS)) {
  result[section] = await list(endpoint)
  console.log(`${section}: ${result[section]!.length}`)
}
/**
 * Draptor ties events to achievements and bestiary creatures by hand (their lists filter by
 * event name; the other lists ignore that filter). Asked for each event TibiaWiki dates, by its
 * name: Draptor names events the way the wiki does. The build adds these to the wiki's own links.
 */
async function eventIds(endpoint: string, event: string): Promise<number[]> {
  let res: Response
  for (let attempt = 1; ; attempt++) {
    res = await fetch(`https://tibiadraptor.com/api/v1/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ page: 1, elementsToShow: PAGE, event }),
    })
    if (res.status !== 429 || attempt >= 5) break
    // Draptor rate-limits bursts; wait as told (or a while) and retry.
    const waitS = Math.max(5, Number(res.headers.get('retry-after')) || 30)
    console.log(`429 on ${endpoint} (${event}), retrying in ${waitS}s`)
    await res.body?.cancel()
    await Bun.sleep(waitS * 1000)
  }
  if (!res.ok) throw new Error(`${endpoint} for event ${event}: HTTP ${res.status}`)
  const body = (await res.json()) as { data: { id: number }[]; meta?: { total?: number } }
  // A filter Draptor ignores returns everything: never take that as the event's.
  if (body.data.length >= PAGE || (body.meta?.total ?? 0) > PAGE) throw new Error(`${endpoint} ignored the event filter`)
  return body.data.map((r) => r.id).sort((a, b) => a - b)
}

const events: Record<string, { achievements?: number[]; bestiary?: number[] }> = {}
for (const { name } of wikiEvents()) {
  const achievements = await eventIds('achievements', name)
  await Bun.sleep(1000)
  const bestiary = await eventIds('bestiary', name)
  await Bun.sleep(1000)
  if (achievements.length || bestiary.length)
    events[name] = { ...(achievements.length ? { achievements } : {}), ...(bestiary.length ? { bestiary } : {}) }
}
console.log(`events: ${Object.keys(events).length} with links (${Object.keys(events).join(', ')})`)

writeFileSync(OUT, JSON.stringify({ source: 'tibiadraptor.com/api/v1', fetchedAt: new Date().toISOString(), ...result, events }, null, 1) + '\n')
