/**
 * An item slot, as the game's containers draw them: the entry's picture in a square whose tint and
 * border show its rarity (like the game's loot-value frames). Common stays a plain slot.
 */
import type { CSSProperties, ReactNode } from 'react'
import type { AnyEntry, Metric, MountEntry, OutfitEntry } from '../data/catalog'
import type { Sex } from '../data/characters'
import { tierOf, TIER_LABEL, type Tier } from '../lib/rarity'
import { IconCrown, IconScroll, IconTrophy } from './icons'
import { CreatureArt, MountArt, OutfitArt } from './LookSprite'
import { useLang } from '../i18n'

export function Slot({
  pct,
  tier,
  rated = true,
  size = 32,
  className,
  children,
}: {
  pct?: number | null
  tier?: Tier
  /** False: no rarity (e.g. Echo Wardens, which auctions don't show). */
  rated?: boolean
  size?: number
  className?: string
  children?: ReactNode
}) {
  useLang()
  const tr = rated ? (tier ?? tierOf(pct ?? null)) : null
  return (
    <span
      className={`slot${tr ? ` tier-${tr}` : ''}${className ? ` ${className}` : ''}`}
      style={{ '--slot': `${size}px` } as CSSProperties}
      title={tr ? TIER_LABEL[tr] : undefined}
    >
      {children}
      {tr && <span className="sr-only">{TIER_LABEL[tr]}</span>}
    </span>
  )
}

/** What fills an entry's slot: creatures, outfits and mounts drawn from their looks (see
 * LookSprite), else its category's icon. */
export function EntryArt({ metric, entry, sex, addons }: { metric: Metric | 'title'; entry: AnyEntry | { key: string; name: string }; sex?: Sex; addons?: number }) {
  switch (metric) {
    case 'title':
      return <IconCrown />
    case 'bestiary':
    case 'bosstiary':
      return <CreatureArt metric={metric} entry={entry} />
    case 'outfit':
      return 'male' in entry ? <OutfitArt outfit={entry as OutfitEntry} sex={sex} addons={addons} /> : <IconTrophy />
    case 'mount':
      return 'ids' in entry ? <MountArt mount={entry as MountEntry} /> : <IconTrophy />
    case 'quest':
      return <IconScroll />
    default:
      return <IconTrophy />
  }
}
