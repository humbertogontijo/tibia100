/**
 * Ids for catalog entries, so characters can be stored and exchanged by id instead of name.
 *
 * - `gid`: the game's own id, as the Tibia client sees it. The client's data (qtclient,
 *   `scrapers/game-ids/generated/qtclient.json`) is the source we trust first:
 *   - achievement: its id (TibiaWiki's, which agrees with every id the client ships);
 *   - bestiary / bosstiary: the creature race id (TibiaWiki's, else the client's by name);
 *   - outfit: the male look type; mount: its look type, the id the client's outfit dialog uses;
 *   - quest (line): the client's quest log id; charm: the client's charm id;
 *   - title: Crystal Server's id (`crystal.json`), since the client only gets titles from the
 *     server. Crystal lags the game, so new titles have none.
 * - `did`: Tibia Draptor's id (none on quest lines: Draptor's quests are the ones inside them) (`scrapers/game-ids/generated/draptor.json`), for reading and writing
 *   its character files. Draptor numbers its lists itself, so this is a name join done once here.
 *
 * Also builds the charm list (Draptor's names, types and stage costs; the client's ids).
 */
import crystal from '../../../scrapers/game-ids/generated/crystal.json'
import draptor from '../../../scrapers/game-ids/generated/draptor.json'
import qtclient from '../../../scrapers/game-ids/generated/qtclient.json'
import { questKey } from './canon.ts'

type Row = { id: number; name: string }
type Entry = {
  key: string
  name: string
  wiki?: string
  female?: string | number | null
  gid?: number
  did?: number
  /** A free account can get it (see `site.ts`). */
  free?: true
  /** Quests: the game's quest log lists it. */
  log?: true
}

export type IdSection =
  | 'achievement'
  | 'bestiary'
  | 'bosstiary'
  | 'quest'
  | 'outfit'
  | 'mount'
  | 'title'
  | 'storeOutfit'
  | 'storeMount'

/** Draptor's list behind each section. Quest lines have none: Draptor's quests are the quests
 * inside them (see `questCatalog`). */
const DRAPTOR_SECTION: Record<Exclude<IdSection, 'quest'>, keyof typeof draptor> = {
  achievement: 'achievements',
  bestiary: 'bestiary',
  bosstiary: 'bosstiary',
  outfit: 'outfits',
  mount: 'mounts',
  title: 'titles',
  storeOutfit: 'outfits',
  storeMount: 'mounts',
}

/** Draptor names that differ from ours beyond the rules in `draptorName` (theirs → our name). */
const DRAPTOR_ALIASES: Partial<Record<IdSection, Record<string, string>>> = {
  bestiary: { 'Horse (Gray)': 'Horse (Grey)' },
  bosstiary: { 'Ascending Ferumbras': 'Ferumbras Mortal Shell', Tentugly: "Tentugly's Head", 'Dragon Pack': 'Despor' },
  outfit: { Captain: 'Captains' },
  title: Object.fromEntries([1, 2, 3, 4, 5].map((g) => [`Beastrider (Grade ${g})`, `Beaststrider (Grade ${g})`])),
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
/** A quest line's name for matching: the client and Draptor sometimes add " Quest" ("Soul War Quest"). */
const lineNorm = (s: string) => norm(s).replace(/quest$/, '')

/**
 * Draptor's spelling → ours: drops " (Mount)" / " Outfit", and of a "male / female" title keeps the
 * male form ("Master / Mistress of Illusion" → "Master of Illusion").
 */
export function draptorName(section: IdSection, name: string): string {
  const alias = DRAPTOR_ALIASES[section === 'storeOutfit' ? 'outfit' : section]?.[name]
  if (alias) return alias
  let n = name.replace(/\s*\(Mount\)$/i, '')
  if (section === 'outfit' || section === 'storeOutfit') n = n.replace(/ Outfit$/, '')
  const slash = n.match(/^(.+?) \/ (\S+)(.*)$/)
  if (slash) n = slash[1]! + slash[3]!
  return n
}

function byName(entries: readonly Entry[]): Map<string, Entry> {
  const map = new Map<string, Entry>()
  for (const e of entries)
    for (const n of [e.name, e.wiki, typeof e.female === 'string' ? e.female : undefined])
      // Our mount names keep the wiki's " (Mount)" where a creature shares the name.
      for (const v of n ? [n, n.replace(/\s*\(Mount\)$/i, '')] : [])
        if (!map.has(norm(v))) map.set(norm(v), e)
  return map
}

export type CharmEntry = { key: string; name: string; type: 'Major' | 'Minor'; costs: number[]; gid?: number; did: number }

/** Every charm, by Draptor's list, with the client's id. */
export function charmCatalog(): CharmEntry[] {
  return (draptor.charms as (Row & { type: string; costs: number[] })[])
    .map((r) => {
      const n = norm(r.name)
      const c = qtclient.charm.find((x) => norm(x.name) === n)
      return {
        key: n,
        name: r.name,
        type: r.type === 'Minor' ? ('Minor' as const) : ('Major' as const),
        costs: r.costs,
        ...(c ? { gid: c.id } : {}),
        did: r.id,
      }
    })
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
}

type Lists = { [S in IdSection]: Entry[] } & {
  bestiary: (Entry & { race?: number })[]
  bosstiary: (Entry & { race?: number })[]
  outfit: (Entry & { male: number | null })[]
  storeOutfit: (Entry & { male: number | null })[]
  mount: (Entry & { ids: string[] })[]
  storeMount: (Entry & { ids: string[] })[]
}

/** Sets `gid` and `did` on the catalog's entries. Returns the names left without a Draptor id. */
export function assignGameIds(cat: Lists): Partial<Record<IdSection, string[]>> {
  for (const e of cat.achievement) e.gid = Number(e.key)
  for (const [entries, rows] of [
    [cat.bestiary, qtclient.monster],
    [cat.bosstiary, qtclient.boss],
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
  const lineIds = new Map(qtclient.quest.map((r) => [lineNorm(r.name), r.id]))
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

  const missing: Partial<Record<IdSection, string[]>> = {}
  for (const section of Object.keys(DRAPTOR_SECTION) as Exclude<IdSection, 'quest'>[]) {
    const names = byName(cat[section])
    for (const r of draptor[DRAPTOR_SECTION[section]] as Row[]) {
      const e = names.get(norm(draptorName(section, r.name)))
      if (e && e.did == null) {
        e.did = r.id
        // Draptor's flag the wiki lacks: a free account can get it.
        if ((r as Row & { free?: boolean }).free) e.free = true
      }
    }
    missing[section] = cat[section].filter((e) => e.did == null).map((e) => e.name)
  }
  return missing
}

export type QuestLineEntry = {
  key: string
  name: string
  /** The client's quest log id. */
  gid?: number
  /** Our tracked (scored) quest line with this key: the bazaar records it finished. */
  tracked?: true
  /** Its quests' keys, in name order. */
  quests: string[]
}
export type SubquestEntry = { key: string; name: string; line: string; did: number }

/**
 * Quest lines and the quests inside them. A quest line is a quest log entry (the client's quest
 * id); a quest always belongs to one. Lines: every one the client knows, plus our tracked ones it
 * doesn't (Dawnport), keyed like the tracked list so the two join. Quests: Draptor's, placed by
 * the quest log entry Draptor files them under; Draptor's quests outside the quest log (chest
 * quests) have no line, so they aren't listed.
 */
export function questCatalog(tracked: readonly { key: string; name: string; gid?: number }[]): {
  questLine: QuestLineEntry[]
  subquest: SubquestEntry[]
} {
  const lines = new Map<string, QuestLineEntry>()
  for (const q of tracked) lines.set(lineNorm(q.name), { key: q.key, name: q.name, ...(q.gid != null ? { gid: q.gid } : {}), tracked: true, quests: [] })
  for (const r of qtclient.quest) {
    const n = lineNorm(r.name)
    if (lines.has(n)) continue
    lines.set(n, { key: questKey(r.name), name: r.name, gid: r.id, quests: [] })
  }
  const subquest: SubquestEntry[] = []
  const used = new Set<string>()
  for (const r of draptor.quests as (Row & { line?: string })[]) {
    if (!r.line) continue
    const line = lines.get(lineNorm(r.line))
    if (!line) throw new Error(`Draptor quest "${r.name}": no quest line "${r.line}" in the client`)
    let key = questKey(r.name)
    if (used.has(key)) key = `${key}_${r.id}`
    used.add(key)
    subquest.push({ key, name: r.name, line: line.key, did: r.id })
    line.quests.push(key)
  }
  subquest.sort((a, b) => a.name.localeCompare(b.name))
  const byKey = new Map(subquest.map((q) => [q.key, q.name]))
  const questLine = [...lines.values()].sort((a, b) => a.name.localeCompare(b.name))
  for (const l of questLine) l.quests.sort((a, b) => byKey.get(a)!.localeCompare(byKey.get(b)!))
  return { questLine, subquest }
}
