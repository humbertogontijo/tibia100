/**
 * An item slot, as the game's containers draw them: the entry's picture in a square whose tint and
 * border show its rarity (like the game's loot-value frames). Common stays a plain slot.
 */
import type { CSSProperties, ReactNode } from 'react'
import type { AnyEntry, Metric, MountEntry, OutfitEntry } from '../data/catalog'
import type { Sex } from '../data/characters'
import { tierOf, TIER_LABEL, type Tier } from '../lib/rarity'
import { assetUrl } from '../lib/paths'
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

/**
 * What fills an entry's slot, as the game client's info banners show the same things
 * (`InfoBannerIcon.qml`): achievements, quests and titles on their own banner; creatures (Bestiary,
 * Bosstiary, Echo Wardens), outfits and mounts drawn from their looks (see LookSprite) on the
 * "unlock" banner, as the client does for bestiary and bosstiary progress, a leader monster (Echo
 * Warden) killed and an outfit part unlocked. The client has no banner of its own for mounts; they
 * get the outfit's. Looks on a banner stand still: no idle animation (a moth flapping, a slime
 * wobbling), like the banner's other art.
 */
export function EntryArt({ metric, entry, sex, addons }: { metric: Metric | 'title'; entry: AnyEntry | { key: string; name: string }; sex?: Sex; addons?: number }) {
  switch (metric) {
    case 'title':
      return <Banner of="title" />
    case 'quest':
      return <Banner of="quests" />
    case 'achievement':
      return <Banner of="achievements" />
    case 'bestiary':
    case 'bosstiary':
      return (
        <Banner of="unlock">
          <CreatureArt metric={metric} entry={entry} still />
        </Banner>
      )
    case 'outfit':
      return <Banner of="unlock">{'male' in entry && <OutfitArt outfit={entry as OutfitEntry} sex={sex} addons={addons} still />}</Banner>
    case 'mount':
      return <Banner of="unlock">{'ids' in entry && <MountArt mount={entry as MountEntry} still />}</Banner>
  }
}

/** One of the client's info banners (72×75, at its own size), with `children` (a 64px look) centred on it. */
function Banner({ of, children }: { of: 'achievements' | 'quests' | 'title' | 'unlock'; children?: ReactNode }) {
  return (
    <span className="banner-art">
      <img className="banner-art-bg" src={assetUrl(`images/tutorial/icon-infobanner-${of}.png`)} alt="" draggable={false} />
      {children}
    </span>
  )
}
