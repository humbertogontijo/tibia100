import { useState, type JSX, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AXES,
  AXIS_LABEL,
  AXIS_PARTS,
  axisShare,
  COMPLETION_PARTS,
  formatCompletion,
  formatShare,
  PART_LABEL,
  PART_RULE,
  PART_UNIT,
  PARTS,
  partShare,
  type Axis,
  type Completion,
  type PartKey,
  type ScorePart,
} from '../lib/completion'
import { completionRatio } from '@tibia100/shared/completion'
import type { PartSource, SourceStatus } from '../lib/partSources'
import { IconAlert, IconCheck, IconChevronDown, IconInfo, IconSliders } from './icons'
import { fmt, labels, t, tr, useLang } from '../i18n'

const STATUS_TITLE: Record<SourceStatus, string> = labels({
  auto: 'status.auto',
  done: 'status.done',
  check: 'status.check',
  todo: 'status.todo',
})

const STATUS_ICON: Record<SourceStatus, () => JSX.Element> = {
  auto: IconCheck,
  done: IconCheck,
  check: IconInfo,
  todo: IconAlert,
}

/** Where a number comes from, linked to it when it can be seen (the Char Bazaar snapshot). */
function SourceText({ source, className }: { source: PartSource; className?: string }) {
  if (!source.to) return <span className={className}>{source.source}</span>
  return (
    <Link
      to={source.to}
      className={`source-link ${className ?? ''}`}
      // The tile around it is a tab: following the link shouldn't also switch tabs.
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {source.source}
    </Link>
  )
}

/** The source line at the bottom of a category tile: an icon and where the number comes from. */
function SourceLine({ source }: { source: PartSource }) {
  const Icon = STATUS_ICON[source.status]
  return (
    <div className={`part-source s-${source.status}`} title={`${STATUS_TITLE[source.status]}. ${source.detail}`}>
      <Icon />
      <span className="sr-only">{STATUS_TITLE[source.status]}: </span>
      <SourceText source={source} className="part-source-text" />
    </div>
  )
}

/** The selected category's source spelled out, with what to do about it (top of the tab). */
export function SourceBanner({ source }: { source: PartSource }) {
  const Icon = STATUS_ICON[source.status]
  return (
    <div className={`source-banner s-${source.status}`}>
      <Icon />
      <p className="grow small">
        <b>{STATUS_TITLE[source.status]}</b>
        {/* "Needs you" is both the status and the source: say it once. */}
        {source.source !== STATUS_TITLE[source.status] && (
          <>
            {' · '}
            <SourceText source={source} />
          </>
        )}
        . <span className="muted">{source.detail}</span>
      </p>
      {source.action && (
        <button
          type="button"
          className={source.status === 'todo' ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
          onClick={source.action.run}
        >
          {source.action.label}
        </button>
      )}
    </div>
  )
}

/** How complete each category is (0..1), or null when the player doesn't count it. */
export type RadarShares = Record<PartKey, number | null>

export function radarShares(c: Completion): RadarShares {
  return Object.fromEntries(PARTS.map((k) => [k, c.parts.includes(k) ? partShare(c, k) : null])) as RadarShares
}

/**
 * The character drawn as a radar: a frame (100%) with one spoke per category, clockwise from the
 * top in `PARTS` order, and the filled shape showing how far each one is. Categories left out sit
 * at the centre. `labels` adds names and percentages around it.
 */
export function CompletionRadar({ completion, size, labels }: { completion: Completion; size?: number; labels?: boolean }) {
  return <Radar shares={radarShares(completion)} size={size} labels={labels} />
}

/** Short names for the radar's labels (the long ones crowd nine spokes). */
const RADAR_LABEL: Record<PartKey, string> = labels({
  achievements: 'part.achievements',
  charm: 'part.charm',
  boss: 'part.boss',
  animus: 'partShort.animus',
  echo: 'partShort.echo',
  outfits: 'part.outfits',
  mounts: 'part.mounts',
  quests: 'partShort.quests',
  titles: 'part.titles',
})

export function Radar({
  shares,
  size = 160,
  labels,
  title,
}: {
  shares: RadarShares
  size?: number
  labels?: boolean
  title?: string
}) {
  useLang()
  const R = 40
  const padX = labels ? 50 : 4
  const padY = labels ? 22 : 4
  const w = 2 * (R + padX)
  const h = 2 * (R + padY)
  const cx = R + padX
  const cy = R + padY
  const keys = PARTS
  const n = keys.length
  const dir = (i: number): [number, number] => {
    const t = (2 * Math.PI * i) / n
    return [Math.sin(t), -Math.cos(t)]
  }
  const at = (i: number, r: number) => {
    const [x, y] = dir(i)
    return `${(cx + x * r).toFixed(2)},${(cy + y * r).toFixed(2)}`
  }
  const ring = (f: number) => keys.map((_, i) => at(i, R * f)).join(' ')
  const shape = keys.map((k, i) => at(i, 2 + (R - 2) * Math.min(1, shares[k] ?? 0))).join(' ')
  const pct = (s: number | null) => (s == null ? '–' : `${Math.floor(s * 100)}%`)
  return (
    <svg
      className={labels ? 'radar radar-labelled' : 'radar'}
      width={size}
      height={(size * h) / w}
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label={`${title ?? t('radar.title')}: ${keys.map((k) => `${PART_LABEL[k]} ${shares[k] == null ? t('radar.notCounted') : pct(shares[k])}`).join(', ')}`}
    >
      <polygon points={ring(0.5)} className="radar-ring" />
      <path d={keys.map((_, i) => `M${cx} ${cy}L${at(i, R)}`).join('')} className="radar-axis" />
      <polygon points={ring(1)} className="radar-frame" />
      <polygon points={shape} className="radar-shape" />
      {labels &&
        keys.map((k, i) => {
          const [x, y] = dir(i)
          const r = R + 5
          const tx = cx + x * r
          const ty = cy + y * r
          const anchor = Math.abs(x) < 0.2 ? 'middle' : x > 0 ? 'start' : 'end'
          // Labels above the centre sit over their spoke, those below under it, sides centred.
          const top = -6.5 + 6.5 * y
          const off = shares[k] == null
          return (
            <text key={k} x={tx} y={ty + top} textAnchor={anchor} className={off ? 'radar-label off' : 'radar-label'}>
              <tspan x={tx} dy="0.75em" className="radar-name">
                {RADAR_LABEL[k]}
              </tspan>
              <tspan x={tx} dy="1.15em" className="radar-pct">
                {pct(shares[k])}
              </tspan>
            </text>
          )
        })}
    </svg>
  )
}

/**
 * The game's points beside a category's count, where it has them (Tibia Draptor shows the same):
 * charm points for bestiary entries and Echo Wardens, boss points, achievement points.
 */
function pointsLine(c: Completion, k: PartKey): string | null {
  const p = k === 'charm' ? c.points.charm : k === 'echo' ? c.points.echo : k === 'boss' ? c.points.boss : k === 'achievements' ? c.points.achievements : null
  if (!p) return null
  const unit = k === 'boss' ? t('points.boss') : k === 'achievements' ? t('points.achievements') : t('points.charm')
  return `${fmt(p.have)} / ${fmt(p.max)} ${unit}`
}

/** A second line under each category's count, where there's more to say. */
const PART_DETAIL: Partial<Record<PartKey, (c: Completion) => string>> = {
  boss: (c) => t('detail.bossesKilled', { n: c.counts.bosses }),
  achievements: (c) => (c.fromProfile.achievements ? t('detail.fromTibia') : ''),
  titles: (c) => (c.fromProfile.titles ? t('detail.fromTibia') : ''),
  outfits: (c) => t('detail.outfitsOwned', { n: c.counts.outfits }),
}

/**
 * One row inside an area card: its share, count, the game's points and its source. With `toggle`
 * it gets a switch to leave it out of the score.
 */
function CategoryRow({
  k,
  completion,
  toggle,
  source,
}: {
  k: PartKey
  completion: Completion
  toggle?: (k: ScorePart) => void
  source?: PartSource
}) {
  const { parts } = completion
  const on = parts.includes(k)
  const have = completion.have[k]
  const max = completion.max[k]
  const f = max > 0 ? Math.min(1, have / max) : 0
  const points = pointsLine(completion, k)
  const detail = PART_DETAIL[k]?.(completion)
  return (
    <div className={`axis-cat cat-${k}${on ? '' : ' part-off'}`}>
      <div className="row between gap-8">
        <span className="axis-cat-label" title={PART_RULE[k]}>
          {PART_LABEL[k]}
        </span>
        <span className="row gap-8">
          <span className="axis-cat-pct">{formatShare(f)}</span>
          {toggle && (
            <label className="part-toggle" title={on ? t('card.counts') : t('card.leftOut')} onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                checked={on}
                disabled={on && parts.length === 1}
                onChange={() => toggle(k)}
                aria-label={t('card.countPart', { part: PART_LABEL[k] })}
              />
            </label>
          )}
        </span>
      </div>
      <div className="part-foot">
        <span className="num">
          {fmt(have)} / {fmt(max)} {PART_UNIT[k]}
        </span>
        <span>{on ? detail : t('tabs.notCounted')}</span>
      </div>
      {points && on && <div className="part-points num">{points}</div>}
      {source && on && <SourceLine source={source} />}
    </div>
  )
}

/**
 * The headline of a character page: the score, the radar and the categories grouped in four
 * areas. With `onAxis` the area cards pick what the page shows below; with `onToggle` the card
 * has its own edit button that gives each category a switch to leave it out of the score.
 */
export function CompletionCard({
  completion,
  name,
  onAxis,
  onToggle,
  onReset,
  sources,
  selected,
  compact = false,
  onCompact,
}: {
  completion: Completion
  name: string
  onAxis?: (a: Axis) => void
  onToggle?: (k: ScorePart) => void
  onReset?: () => void
  /** Where each category's number comes from, with what the player can do about it. */
  sources?: Record<PartKey, PartSource>
  /** The area open below the card. */
  selected?: Axis
  /** Show the strip: the score and the four areas on one line, leaving the room to the lists. */
  compact?: boolean
  /** Switch between the strip and the full card (offers the buttons for it). */
  onCompact?: (compact: boolean) => void
}) {
  const { parts } = completion
  const custom = parts.length < COMPLETION_PARTS.length
  const live = parts.filter((k) => completion.max[k] > 0).length
  const needs = sources ? parts.filter((k) => sources[k].status === 'todo').length : 0
  const [choosing, setChoosing] = useState(false)
  useLang()
  const toggle = choosing ? onToggle : undefined
  if (compact)
    return (
      <section className="card completion completion-compact" aria-label={t('card.completionOf', { name })}>
        <div className="compact-score">
          <CompletionRadar completion={completion} size={56} />
          <div>
            <span className="eyebrow">{t('card.completed')}</span>
            <div className="compact-pct" title={t('card.draptorRounding')}>
              {formatCompletion(completion.ratio)}
            </div>
          </div>
        </div>
        <div className="compact-axes" role={onAxis ? 'tablist' : undefined} aria-label={onAxis ? t('tabs.areas') : undefined}>
          {AXES.map((a) => {
            const share = axisShare(completion, a)
            const f = share ?? completionRatio(completion.have, completion.max, AXIS_PARTS[a])
            const body = (
              <>
                <span className="row between gap-8">
                  <span className="part-label">{AXIS_LABEL[a]}</span>
                  <span className="part-pct">{formatShare(f)}</span>
                </span>
                <span className="part-bar" aria-hidden>
                  <span style={{ width: `${Math.min(100, f * 100)}%` }} />
                </span>
              </>
            )
            const cls = `compact-axis axis-${a}${share == null ? ' part-off' : ''}${selected === a ? ' part-selected' : ''}`
            return onAxis ? (
              <button key={a} type="button" role="tab" aria-selected={selected === a} className={cls} onClick={() => onAxis(a)}>
                {body}
              </button>
            ) : (
              <div key={a} className={cls}>
                {body}
              </div>
            )
          })}
        </div>
        {onCompact && (
          <button type="button" className="btn btn-sm btn-ghost compact-toggle" aria-expanded={false} onClick={() => onCompact(false)}>
            {needs > 0 ? <b className="s-todo">{t('card.needsYou', { n: needs })}</b> : t('card.showDetails')}
            <IconChevronDown />
          </button>
        )}
      </section>
    )
  return (
    <section className="card completion" aria-label={t('card.completionOf', { name })}>
      <div className="completion-main">
        <CompletionRadar completion={completion} size={260} labels />
        <div className="completion-score">
          <div className="completion-head">
            <span className="eyebrow">
              {custom ? t('card.completedOf', { n: parts.length, total: COMPLETION_PARTS.length }) : t('card.completed')}
            </span>
            <span className="row gap-8">
              {onCompact && !choosing && (
                <button type="button" className="btn btn-sm btn-ghost" aria-expanded onClick={() => onCompact(true)}>
                  {t('card.hideDetails')}
                </button>
              )}
              {onToggle && (
                <button
                  type="button"
                  className={choosing ? 'btn btn-sm btn-primary' : 'btn btn-sm'}
                  aria-pressed={choosing}
                  aria-label={choosing ? t('card.doneChoosing') : t('card.chooseCount')}
                  title={choosing ? undefined : t('card.chooseCount')}
                  onClick={() => setChoosing((c) => !c)}
                >
                  {choosing ? (
                    <>
                      <IconCheck /> {t('card.done')}
                    </>
                  ) : (
                    <IconSliders />
                  )}
                </button>
              )}
            </span>
          </div>
          <div className="completion-pct" title={t('card.draptorRounding')}>
            {formatCompletion(completion.ratio)}
          </div>
          <div className="completion-sub">
            {t('card.averageOf', { n: live })}
            {completion.percentile != null && (
              <>
                {' · '}
                {tr('card.aheadOf', { pct: <b>{fmt(completion.percentile)}%</b> })}
              </>
            )}
          </div>
          <div className="completion-bar" aria-hidden>
            <span style={{ width: `${completion.exact * 100}%` }} />
          </div>
          <div className="completion-free" title={t('card.freeHint')}>
            {tr('card.freeScore', { pct: <b>{formatCompletion(completion.free.ratio)}</b> })}
          </div>
        </div>
      </div>
      <div className="completion-parts" role={onAxis ? 'tablist' : undefined} aria-label={onAxis ? t('tabs.areas') : undefined}>
        {AXES.map((a) => {
          const share = axisShare(completion, a)
          const on = share != null
          // A left-out area still shows how far it is, as if all of it counted.
          const f = share ?? completionRatio(completion.have, completion.max, AXIS_PARTS[a])
          return (
            <div
              key={a}
              className={`part axis axis-${a}${on ? '' : ' part-off'}${onAxis ? ' part-tab' : ''}${selected === a ? ' part-selected' : ''}`}
              {...(onAxis
                ? {
                    role: 'tab',
                    tabIndex: 0,
                    'aria-selected': selected === a,
                    onClick: () => onAxis(a),
                    onKeyDown: (e: KeyboardEvent) => {
                      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
                      e.preventDefault()
                      onAxis(a)
                    },
                  }
                : {})}
            >
              <div className="row between gap-8">
                <span className="part-label">{AXIS_LABEL[a]}</span>
                <span className="part-pct">{formatShare(f)}</span>
              </div>
              <div className="part-bar" aria-hidden>
                <span style={{ width: `${Math.min(100, f * 100)}%` }} />
              </div>
              <div className="axis-cats">
                {AXIS_PARTS[a].map((k) => (
                  <CategoryRow key={k} k={k} completion={completion} toggle={toggle} source={sources?.[k]} />
                ))}
              </div>
            </div>
          )
        })}
      </div>
      <p className="completion-formula">
        {needs > 0 && (
          <>
            <b className="s-todo">{t('card.needsYou', { n: needs })}</b> {t('card.needsYouRest')}{' '}
          </>
        )}
        {toggle ? `${t('card.untickHint')} ` : ''}
        {onAxis && !toggle ? `${t('card.pickHint')} ` : ''}
        {custom && onReset && (
          <>
            <button type="button" className="linkish" onClick={onReset}>
              {t('card.countAll')}
            </button>
            {' · '}
          </>
        )}
        <Link to="/about">{t('layout.howScore')}</Link>
      </p>
    </section>
  )
}

/** Compact score for cards and lists. */
export function ScoreBadge({ completion }: { completion: Completion }) {
  useLang()
  return (
    <span className="score-badge">
      <CompletionRadar completion={completion} size={36} />
      <span>
        <b>{formatCompletion(completion.ratio)}</b>
        <small>{t('card.completedSmall')}</small>
      </span>
    </span>
  )
}
