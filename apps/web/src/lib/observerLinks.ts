/**
 * Ties what Observer reports (a raid, a mini world change, an event) to catalog entries, so a
 * character page can say "this is your chance at X". Two ways in:
 *
 * - the notification mentions an entry by name ("Ferumbras", "Dragon Lord", an achievement), or
 * - the thing itself (an event or mini world change title, e.g. "Bewitched") shows up in an
 *   entry's own text: an achievement's description or how-to, or the places a creature lives.
 *
 * Mini world changes don't go through either: they offer exactly what their hand-written list
 * (`catalog.mwc`, from TibiaWiki) says, and nothing when it isn't one we know. Guessing from names
 * offered unrelated things (the Nightmare outfit for "Nightmare River", desert creatures for "Nomads").
 */
import type { WorldActivity } from '@tibia100/tibia-observer'
import { METRICS, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import type { MiniWorldChangeEntry } from '@tibia100/shared/siteData'
import { hasComplete, type Character } from '../data/characters'

export type RelatedEntry = { metric: Metric; key: string; name: string }
/** What an activity offers, and whether the character already has it (always false without one). */
export type Offer = RelatedEntry & {
  owned: boolean
  /** Half there: an outfit the character has without all its addons. */
  partial?: 'addons'
}

/** Names shorter than this are too common to count as a mention ("Rat", "Orc"). */
const MIN_NAME = 4
const MIN_TOPIC = 5
/** Most interesting first. */
const ORDER: Metric[] = ['bosstiary', 'achievement', 'outfit', 'mount', 'quest', 'bestiary']

const norm = (s: string) =>
  ` ${s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `

type Indexed = { metric: Metric; key: string; name: string; needle: string; about: string }

const cache = new WeakMap<Catalog, Indexed[]>()

function aboutText(metric: Metric, e: AnyEntry): string {
  const parts: (string | undefined)[] = []
  if (metric === 'achievement' && 'spoiler' in e) parts.push(e.description, e.spoiler)
  if ((metric === 'bestiary' || metric === 'bosstiary') && 'loc' in e) parts.push(...(e.loc ?? []))
  return norm(parts.filter(Boolean).join(' '))
}

function index(catalog: Catalog): Indexed[] {
  let list = cache.get(catalog)
  if (list) return list
  list = []
  for (const metric of METRICS) {
    for (const e of catalog[metric] as AnyEntry[]) {
      const needle = norm(e.name)
      list.push({ metric, key: e.key, name: e.name, needle: needle.trim().length >= MIN_NAME ? needle : '', about: aboutText(metric, e) })
    }
  }
  cache.set(catalog, list)
  return list
}

/**
 * The catalog's mini world change a notification is about. Observer may name it, a variant of it
 * ("Nightmare River") or its area ("Hunter Camp"), or carry the town crier's message.
 */
export function miniWorldChange(catalog: Catalog, item: Pick<WorldActivity, 'text' | 'topic'>): MiniWorldChangeEntry | null {
  const list = catalog.mwc ?? []
  const title = item.topic ? norm(item.topic).trim() : ''
  const names = (m: MiniWorldChangeEntry) => [m.name, ...(m.aliases ?? [])].map((n) => norm(n).trim())
  if (title) {
    const exact = list.find((m) => names(m).includes(title))
    if (exact) return exact
    const near = list.find((m) => names(m).some((n) => n.length >= 5 && (title.includes(n) || n.includes(title))))
    if (near) return near
  }
  const text = norm(item.text)
  return list.find((m) => (m.messages ?? []).some((msg) => text.includes(norm(msg).slice(0, 48)))) ?? null
}

/** Everything `item` is a chance at, missing first (then most interesting first), with ownership. */
export function activityOffers(
  catalog: Catalog,
  item: Pick<WorldActivity, 'text' | 'topic' | 'kind'> & Partial<Pick<WorldActivity, 'area' | 'subarea'>>,
  character?: Character,
): Offer[] {
  const out = new Map<string, Offer>()
  const add = (metric: Metric, key: string, name: string) => {
    const id = `${metric}:${key}`
    if (!out.has(id)) out.set(id, { metric, key, name, owned: character ? hasComplete(character, metric, key) : false })
  }
  if (item.kind === 'miniWorldChange') {
    // Its list, and only that; one we don't know offers nothing rather than a guess.
    const m = miniWorldChange(catalog, item)
    for (const metric of METRICS)
      for (const key of m?.[metric] ?? []) {
        const e = (catalog.index[metric] as Map<string, AnyEntry>).get(key)
        if (e) add(metric, key, e.name)
      }
  } else {
    // A raid's text is only its area, so a name it mentions ("Vampire Crypts") is a guess: used
    // only when nothing is known to raid there.
    const raid = item.kind === 'raid' ? raidCandidates(catalog, item) : []
    for (const x of raid.length ? raid : matches(catalog, item)) add(x.metric, x.key, x.name)
  }
  return [...out.values()].sort(
    (a, b) => Number(a.owned) - Number(b.owned) || ORDER.indexOf(a.metric) - ORDER.indexOf(b.metric) || a.name.localeCompare(b.name),
  )
}

type Placed = { key: string; name: string; class?: string | null; loc?: string[]; raid?: string[] }

/**
 * Creatures a raid in this area may bring: the ones TibiaWiki says show up in raids there, and the
 * Nemesis bosses (rare raid and random spawns) that live there. The subarea, once Observer reveals
 * it, decides; until then (or when nothing lives in the subarea) the area does.
 */
export function raidCandidates(catalog: Catalog, raid: { area?: string; subarea?: string }): RelatedEntry[] {
  const at = (place: string | undefined) => {
    const p = place ? norm(place).trim() : ''
    if (!p) return []
    const out: RelatedEntry[] = []
    for (const metric of ['bosstiary', 'bestiary'] as const)
      for (const e of catalog[metric] as Placed[]) {
        const places = [...(e.raid ?? []), ...(metric === 'bosstiary' && e.class === 'Nemesis' ? (e.loc ?? []) : [])]
        if (places.some((x) => norm(x).trim() === p)) out.push({ metric, key: e.key, name: e.name })
      }
    return out
  }
  const sub = at(raid.subarea)
  return sub.length ? sub : at(raid.area)
}

function matches(catalog: Catalog, item: Pick<WorldActivity, 'text' | 'topic'>): Indexed[] {
  const text = norm(item.text)
  const topic = item.topic && item.topic.trim().length >= MIN_TOPIC ? norm(item.topic) : null
  return index(catalog).filter((x) => (x.needle && text.includes(x.needle)) || (topic != null && x.about.includes(topic)))
}

/** Entries related to `item`, most interesting first; with a character, only the ones it's missing. */
export function relatedEntries(catalog: Catalog, item: Pick<WorldActivity, 'text' | 'topic'>, character?: Character, max = 6): RelatedEntry[] {
  const found = matches(catalog, item)
  // The topic itself is often an entry too (the "Bewitched" quest line); it's still related.
  const seen = new Set<string>()
  return found
    .filter((x) => !character || !hasComplete(character, x.metric, x.key))
    .filter((x) => {
      const id = `${x.metric}:${x.key}`
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .sort((a, b) => ORDER.indexOf(a.metric) - ORDER.indexOf(b.metric) || a.name.localeCompare(b.name))
    .slice(0, max)
    .map(({ metric, key, name }) => ({ metric, key, name }))
}
