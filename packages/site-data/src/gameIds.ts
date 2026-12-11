/**
 * Ids for catalog entries, so characters can be stored and exchanged by id instead of name.
 *
 * `gid`: the game's own id, as the Tibia client sees it. The client's static data
 * (`data/tibia-client/staticdata.json`) is the source we trust first:
 * - achievement: its id (TibiaWiki's, which agrees with every id the client ships);
 * - bestiary / bosstiary: the monster race id (TibiaWiki's, else the client's by name). The wiki's
 *   `race` only feeds this and is dropped: `gid` is the one race id the catalog publishes (the
 *   Cyclopedia lists a class by it);
 * - outfit: the male look type; mount: its look type, the id the client's outfit dialog uses;
 * - quest (line): the client's quest log id;
 * - title and charm: Crystal Server's id (`crystal.json`), since the client doesn't ship them in
 *   staticdata. Crystal lags the game, so new entries may have none.
 *
 * Also sets the free-account flag TibiaWiki lacks (`kept/freeAccount.ts`), and builds the charm
 * list and the quests inside quest lines from the hand-kept lists in `kept/`.
 */
import crystal from '@tibia100/data/crystal-server/crystal'
import staticdata from '@tibia100/data/tibia-client/staticdata'
import type { CharmEntry, QuestLineEntry, SubquestEntry } from '@tibia100/shared/siteData'
import { questKey } from '@tibia100/tibia-bazaar/canon'
import { CHARMS } from './kept/charms.ts'
import { FREE_ACCOUNT } from './kept/freeAccount.ts'
import { SUBQUESTS } from './kept/subquests.ts'

type Entry = {
  key: string
  name: string
  wiki?: string
  female?: string | number | null
  gid?: number
  /** A free account can get it (see `site/catalog.ts`). */
  free?: true
  /** Quests: the game's quest log lists it. */
  log?: true
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** A quest line's name for matching: the client sometimes adds " Quest" ("Soul War Quest"). */
const lineNorm = (s: string) => norm(s).replace(/quest$/, '')

function byName(entries: readonly Entry[]): Map<string, Entry> {
  const map = new Map<string, Entry>()
  for (const e of entries)
    for (const n of [e.name, e.wiki, typeof e.female === 'string' ? e.female : undefined])
      // Our mount names keep the wiki's " (Mount)" where a monster shares the name.
      for (const v of n ? [n, n.replace(/\s*\(Mount\)$/i, '')] : [])
        if (!map.has(norm(v))) map.set(norm(v), e)
  return map
}


/** Every charm (`kept/charms.ts`), with Crystal Server's id. */
export function charmCatalog(): CharmEntry[] {
  const charmIds = new Map(
    crystal.charm.map((x) => [x.code === 'VAMPIRIC' ? 'vampiricembrace' : norm(x.code), x.id]),
  )
  return CHARMS.map((r) => {
    const n = norm(r.name)
    const gid = charmIds.get(n)
    return { key: n, name: r.name, type: r.type, costs: [...r.costs], ...(gid != null ? { gid } : {}) }
  }).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
}

type Lists = {
  achievement: Entry[]
  quest: Entry[]
  title: Entry[]
  bestiary: (Entry & { race?: number })[]
  bosstiary: (Entry & { race?: number })[]
  outfit: (Entry & { male: number | null })[]
  storeOutfit: (Entry & { male: number | null })[]
  mount: (Entry & { ids: string[] })[]
  storeMount: (Entry & { ids: string[] })[]
}

/** Sets `gid` and the free-account flag on the catalog's entries. Returns the free-account keys
 * (`kept/freeAccount.ts`) the catalog doesn't list: renamed or dropped entries to fix there. */
export function assignGameIds(cat: Lists): Partial<Record<keyof typeof FREE_ACCOUNT, string[]>> {
  for (const e of cat.achievement) e.gid = Number(e.key)
  for (const [entries, rows] of [
    [cat.bestiary, staticdata.monster],
    [cat.bosstiary, staticdata.boss],
  ] as const) {
    // The client can list a name under more than one race (a boss's variants): keep the wiki's
    // race when it is one of them, and take the client's only when it is unambiguous.
    const races = new Map<string, number[]>()
    for (const r of rows) races.set(norm(r.name), [...(races.get(norm(r.name)) ?? []), r.id])
    for (const e of entries) {
      const ids = races.get(norm(e.name)) ?? []
      if (e.race && (ids.length === 0 || ids.includes(e.race))) e.gid = e.race
      else if (ids.length === 1) e.gid = ids[0]
      else if (e.race) e.gid = e.race
      delete e.race
    }
  }
  for (const e of [...cat.outfit, ...cat.storeOutfit]) if (e.male != null) e.gid = e.male

  // A mount is its look type. The few with several looks (Rented Horse) take the one the servers use.
  const crystalLooks = new Set(crystal.mount.map((m) => String(m.look)))
  for (const e of [...cat.mount, ...cat.storeMount]) {
    const look = e.ids.find((l) => crystalLooks.has(l)) ?? e.ids[0]
    if (look) e.gid = Number(look)
  }

  // A quest line is the client's quest log entry; the quest log lists exactly the lines it has an id for.
  const lineIds = new Map(staticdata.quest.map((r) => [lineNorm(r.name), r.id]))
  for (const e of cat.quest) {
    const id = lineIds.get(lineNorm(e.name))
    if (id != null) {
      e.gid = id
      e.log = true
    }
  }
  const titles = byName(cat.title)
  for (const r of crystal.title) {
    const e = titles.get(norm(r.name))
    if (e && e.gid == null) e.gid = r.id
  }

  const missing: Partial<Record<keyof typeof FREE_ACCOUNT, string[]>> = {}
  for (const [section, keys] of Object.entries(FREE_ACCOUNT) as [keyof typeof FREE_ACCOUNT, readonly string[]][]) {
    const byKey = new Map(cat[section].map((e) => [e.key, e]))
    for (const key of keys) {
      const e = byKey.get(key)
      if (e) e.free = true
      else (missing[section] ??= []).push(key)
    }
  }
  return missing
}


/**
 * Quest lines and the quests inside them. A quest line is a quest log entry (the client's quest
 * id); a quest always belongs to one. Lines: every one the client knows, plus our tracked ones it
 * doesn't (Dawnport), keyed like the tracked list so the two join. Quests: the hand-kept list
 * (`kept/subquests.ts`), which names each one's line by key.
 */
export function questCatalog(tracked: readonly { key: string; name: string; gid?: number }[]): {
  questLine: QuestLineEntry[]
  subquest: SubquestEntry[]
} {
  const lines = new Map<string, QuestLineEntry>()
  for (const q of tracked) lines.set(lineNorm(q.name), { key: q.key, name: q.name, ...(q.gid != null ? { gid: q.gid } : {}), tracked: true, quests: [] })
  for (const r of staticdata.quest) {
    const n = lineNorm(r.name)
    if (lines.has(n)) continue
    lines.set(n, { key: questKey(r.name), name: r.name, gid: r.id, quests: [] })
  }
  const byKey = new Map([...lines.values()].map((l) => [l.key, l]))
  const subquest: SubquestEntry[] = SUBQUESTS.map((q) => {
    const line = byKey.get(q.line)
    if (!line) throw new Error(`kept/subquests.ts: quest "${q.name}" is in quest line "${q.line}", which neither the client nor the bazaar lists`)
    line.quests.push(q.key)
    return { ...q }
  }).sort((a, b) => a.name.localeCompare(b.name))
  const names = new Map(subquest.map((q) => [q.key, q.name]))
  const questLine = [...lines.values()].sort((a, b) => a.name.localeCompare(b.name))
  for (const l of questLine) l.quests.sort((a, b) => names.get(a)!.localeCompare(names.get(b)!))
  return { questLine, subquest }
}
