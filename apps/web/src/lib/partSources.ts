import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { snapshotPath } from '../data/lookup'
import { bestiaryDone, likelyTitles, type Completion, type PartKey } from './completion'

/** auto: tibia.com keeps it current · done: filled in · check: may be stale · todo: needs the player. */
export type SourceStatus = 'auto' | 'done' | 'check' | 'todo'

export type PartSource = {
  status: SourceStatus
  /** Where the number comes from, in a word or two. */
  source: string
  /** Where to see that source for yourself: an in-app path (the Char Bazaar snapshot). */
  to?: string
  /** The longer story, for the tooltip. */
  detail: string
  action?: { label: string; run: () => void }
}

const RANK: Record<SourceStatus, number> = { auto: 0, done: 1, check: 2, todo: 3 }

function ago(iso: string): string {
  const ms = Date.now() - Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const h = Math.round(ms / 3600_000)
  if (h < 1) return 'just now'
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

/**
 * Where each category's number comes from: what tibia.com (through TibiaData) fills in on its own,
 * what came from a Char Bazaar snapshot, and what only the player can tell us.
 */
export function partSources(
  catalog: Catalog,
  c: Character,
  completion: Completion,
  on: { paste: () => void; open: (k: PartKey) => void },
): Record<PartKey, PartSource> {
  const p = c.profile
  const tibia = p ? `Tibia.com · ${ago(p.checkedAt)}` : 'Tibia.com'
  const snapshot = c.source.kind === 'bazaar' ? c.source.auctionDate : null
  // The auction the snapshot came from; older saves only know the date.
  const auction =
    c.source.kind === 'bazaar' && c.source.auctionId > 0
      ? { source: 'Char Bazaar snapshot', to: snapshotPath(c.source.auctionId) }
      : { source: `Char Bazaar · ${snapshot}` }
  const open = (k: PartKey, label: string) => ({ label, run: () => on.open(k) })

  const listed = (k: PartKey, label: string, count: number, unit: string): PartSource =>
    count === 0
      ? {
          status: 'todo',
          source: 'Needs you',
          detail: `Tibia.com doesn't show ${label}, so fill them in here.`,
          action: open(k, 'Fill in'),
        }
      : snapshot
        ? {
            status: 'check',
            ...auction,
            detail: `${count} ${unit} from the Char Bazaar snapshot of ${snapshot}. Anything since then needs updating here.`,
            action: open(k, 'Update'),
          }
        : { status: 'done', source: 'You', detail: `${count} ${unit}, filled in by you.`, action: open(k, 'Update') }

  let points = 0
  for (const k of new Set(c.achievement)) points += catalog.index.achievement.get(k)?.points ?? 0
  const achievements: PartSource =
    p?.achievementPoints != null
      ? points > p.achievementPoints && completion.fromProfile.achievements
        ? {
            status: 'auto',
            source: tibia,
            detail: `${p.achievementPoints.toLocaleString()} points from Tibia.com count in the score. Your list adds up to ${points.toLocaleString()}: tibia.com's achievements page covers the whole account, and some achievements stop counting points (after a quest reset), so Tibia.com's own number wins.`,
          }
        : points >= p.achievementPoints
        ? {
            status: 'auto',
            source: tibia,
            detail: `${p.achievementPoints.toLocaleString()} points from Tibia.com, and your list covers all of them.`,
          }
        : {
            status: 'check',
            source: tibia,
            detail: `${p.achievementPoints.toLocaleString()} points from Tibia.com count in the score. Your list covers ${points.toLocaleString()} of them: paste your achievements page so the plan knows which are missing.`,
            action: { label: 'Paste', run: on.paste },
          }
      : {
          status: 'todo',
          source: 'Needs you',
          detail: `Tibia.com didn’t answer for this character yet, so the score adds up the ${c.achievement.length} achievements listed here.`,
          action: { label: 'Paste', run: on.paste },
        }

  const ticked = completion.counts.titlesTicked
  const likely = likelyTitles(catalog, c, completion).filter((k) => !(c.title ?? []).includes(k)).length
  const likelyNote = likely > 0 ? ` Your data points to ${likely} you haven’t marked.` : ''
  const titles: PartSource =
    p?.titles != null
      ? ticked >= p.titles
        ? { status: 'auto', source: tibia, detail: `${p.titles} titles from Tibia.com, all marked.` }
        : {
            status: 'check',
            source: tibia,
            detail: `${p.titles} titles from Tibia.com count in the score. It doesn’t say which, so mark them (${ticked} so far) to see what’s left.${likelyNote}`,
            action: open('titles', 'Mark'),
          }
      : {
          status: ticked ? 'done' : 'todo',
          source: ticked ? 'You' : 'Needs you',
          detail: `Tibia.com didn’t answer for this character yet, so the score counts the ${ticked} titles you marked.${likelyNote}`,
          action: open('titles', 'Mark'),
        }

  const finished = c.bestiary.filter((k) => bestiaryDone(c, k)).length
  const bestiary = listed('charm', 'the bestiary', finished, 'finished creatures')
  const echo = c.echo?.length ?? 0
  // Echo Wardens: nothing public records them, but having none is normal, so it's only a hint.
  const charm: PartSource = {
    ...bestiary,
    status: RANK[bestiary.status] >= RANK.check || echo ? bestiary.status : 'check',
    detail: `${bestiary.detail} ${echo ? `${echo} Echo Wardens marked` : 'No Echo Wardens marked'}: nothing public records them, so only you can.`,
  }

  const animusCount = c.animus?.length ?? 0
  return {
    charm,
    boss: listed('boss', 'the bosstiary', c.bosstiary.length, 'bosses'),
    achievements,
    titles,
    quests: listed('quests', 'quest lines', c.quest.length, 'quest lines'),
    outfits: listed('outfits', 'outfits', Object.keys(c.outfit).length, 'outfits'),
    mounts: listed('mounts', 'mounts', c.mount.length, 'mounts'),
    animus:
      animusCount === 0
        ? {
            status: 'todo',
            source: 'Needs you',
            detail: 'Tibia.com doesn’t show Animus Masteries. A Char Bazaar snapshot fills them in; otherwise tick them here.',
            action: open('animus', 'Tick'),
          }
        : listed('animus', 'Animus Masteries', animusCount, 'masteries'),
  }
}
