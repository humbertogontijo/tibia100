/**
 * Ties what Observer reports (a raid, a mini world change, an event) to catalog entries, so a
 * character page can say "this is your chance at X". Two ways in:
 *
 * - the notification mentions an entry by name ("Ferumbras", "Dragon Lord", an achievement), or
 * - the thing itself (an event or mini world change title, e.g. "Bewitched") shows up in an
 *   entry's own text: an achievement's description or how-to, or the places a creature lives.
 */
import type { WorldActivity } from '@tibia100/tibia-observer'
import { METRICS, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { hasComplete, type Character } from '../data/characters'

export type RelatedEntry = { metric: Metric; key: string; name: string }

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

/** Entries related to `item`, most interesting first; with a character, only the ones it's missing. */
export function relatedEntries(catalog: Catalog, item: Pick<WorldActivity, 'text' | 'topic'>, character?: Character, max = 6): RelatedEntry[] {
  const text = norm(item.text)
  const topic = item.topic && item.topic.trim().length >= MIN_TOPIC ? norm(item.topic) : null
  const found = index(catalog).filter(
    (x) => (x.needle && text.includes(x.needle)) || (topic != null && x.about.includes(topic)),
  )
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
