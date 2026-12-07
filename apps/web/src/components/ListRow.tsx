/**
 * The one row every list uses (category lists, the planner, titles): a lead (a
 * checkbox while editing, or a rank), the entry's slot, its name with tags and a line below, and a
 * right-hand cell (rarity, or what it's worth). The slot is big enough for outfit and mount sprites
 * at their natural size; ownership shows as a check on the slot, not as a checkbox.
 */
import type { ReactNode } from 'react'
import type { Tier } from '../lib/rarity'
import { openRowProps } from './EntryDetails'
import { IconCheck } from './icons'
import { Slot } from './Slot'
import { useT } from '../i18n'

export const ROW_SLOT = 64

export function ListRow({
  as: Tag = 'li',
  lead,
  rank,
  art,
  pct,
  tier,
  rated = true,
  owned,
  badges,
  name,
  tags,
  meta,
  children,
  right,
  onOpen,
  hint,
}: {
  as?: 'li' | 'div'
  /** A checkbox (editing). */
  lead?: ReactNode
  /** The row's place in a ranked list (shown instead of `lead`). */
  rank?: number
  /** What fills the slot. */
  art: ReactNode
  pct?: number | null
  tier?: Tier
  /** False: the slot shows no rarity. */
  rated?: boolean
  /** true: a check on the slot. undefined: no character, nothing shown. Dims the art when false. */
  owned?: boolean
  /** Marks pinned to the slot's top corners (bestiary: Animus Mastery left, Echo Warden right). */
  badges?: ReactNode
  name: ReactNode
  /** Small labels after the name. */
  tags?: ReactNode
  /** The line below the name. */
  meta?: ReactNode
  /** Under the meta line (step bars, addon toggles). */
  children?: ReactNode
  right?: ReactNode
  onOpen?: (() => void) | null
  /** Hover text for the whole row. */
  hint?: string
}) {
  const t = useT()
  const hasLead = rank != null || lead != null
  return (
    <Tag
      role={Tag === 'div' ? 'listitem' : undefined}
      className={`list-row${hasLead ? '' : ' no-lead'}${rank != null ? ' ranked' : ''}${owned === false ? ' missing' : ''}`}
      title={hint}
      {...openRowProps(onOpen ?? null)}
    >
      {rank != null ? <span className="rank">{rank}</span> : lead}
      <Slot pct={pct} tier={tier} rated={rated} size={ROW_SLOT} className="slot-big">
        {art}
        {badges}
        {owned && (
          <span className="slot-owned" title={t('cat.youHave')}>
            <IconCheck />
            <span className="sr-only">{t('cat.youHave')}</span>
          </span>
        )}
      </Slot>
      <div className="list-row-body">
        <div className="list-row-name">
          <b>{name}</b>
          {tags}
        </div>
        {meta && <div className="list-row-meta">{meta}</div>}
        {children}
      </div>
      <div className="list-row-right">{right}</div>
    </Tag>
  )
}
