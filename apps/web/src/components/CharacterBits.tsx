import { useEffect, useRef, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { countPercentile, holderPct, METRIC_LABEL, METRICS, type AnyEntry, type Catalog, type Metric, type OutfitEntry } from '../data/catalog'
import { ownedCount, type Character } from '../data/characters'
import { outfitFullPct, rarestOwned, type Owned } from '../lib/insights'
import { formatPct, TIER_MAX_PCT, tierOf } from '../lib/rarity'
import { outfitSprite } from '../lib/sprites'
import { Sprite, TierBadge } from './ui'

/** The character's look: their rarest owned outfit, else a monogram. */
export function Avatar({ catalog, character, large }: { catalog: Catalog | null; character: Character; large?: boolean }) {
  let src: string | null = null
  if (catalog) {
    const best = Object.entries(character.outfit)
      .map(([k, a]) => ({ o: catalog.index.outfit.get(k), a }))
      .filter((x) => x.o && x.o.holders != null)
      .sort((x, y) => x.o!.holders! - y.o!.holders!)[0]
    if (best?.o) {
      const look = character.sex === 'female' ? (best.o.female ?? best.o.male) : (best.o.male ?? best.o.female)
      src = outfitSprite(look, best.a)
    }
  }
  return (
    <span className={large ? 'avatar avatar-lg' : 'avatar'}>
      <Sprite src={src} alt={character.name} />
    </span>
  )
}

export function characterMeta(c: Character): string[] {
  return [c.level != null ? `Level ${c.level}` : null, c.vocation || null, c.world || null].filter(
    (x): x is string => Boolean(x),
  )
}

const CARD_METRICS: Metric[] = ['achievement', 'bosstiary', 'mount']

export function CharacterCard({ catalog, character }: { catalog: Catalog | null; character: Character }) {
  const top = catalog ? rarestOwned(catalog, character, 1)[0] : undefined
  return (
    <Link to={`/c/${character.id}`} className="card char-card">
      <div className="head">
        <Avatar catalog={catalog} character={character} />
        <div className="grow">
          <h3>{character.name}</h3>
          <div className="meta">{characterMeta(character).join(' · ') || 'No details yet'}</div>
        </div>
        {character.source.kind === 'shared' && <span className="badge tier-common">Friend</span>}
      </div>
      <div className="stats">
        {CARD_METRICS.map((m) => {
          const n = ownedCount(character, m, catalog ?? undefined)
          const p = catalog && n ? countPercentile(catalog, m, n) : null
          return (
            <div className="mini-stat" key={m}>
              <div className="v">{n}</div>
              <div className="l">
                {METRIC_LABEL[m]}
                {p != null ? ` · top ${Math.max(1, 100 - p)}%` : ''}
              </div>
            </div>
          )
        })}
      </div>
      {top ? <RareLine item={top} /> : <span className="muted small">Add achievements, bosses and more to see what's rare →</span>}
    </Link>
  )
}

function RareLine({ item }: { item: Owned }) {
  return (
    <div className="row gap-8 small" style={{ minWidth: 0 }}>
      <span className="muted">Rarest:</span>
      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.entry.name}</b>
      <span className="grow" />
      <TierBadge pct={item.pct} />
    </div>
  )
}

export function RareTile({ item, sub }: { item: Owned; sub?: string }) {
  const tier = tierOf(item.pct)
  return (
    <div className={`rare-tile tier-${tier}`}>
      <div className="grow">
        <div className="name" title={item.entry.name}>
          {item.entry.name}
        </div>
        <div className="sub">
          {sub ?? METRIC_LABEL[item.metric]} · {item.pct == null ? 'none seen' : formatPct(item.pct)}
        </div>
      </div>
      <TierBadge tier={tier} />
    </div>
  )
}

/** Entries held by under 1% of characters (or nobody in the sample): epic or rarer. */
function rareCount(catalog: Catalog, m: Metric): number {
  return (catalog[m] as AnyEntry[]).filter((e) => {
    const pct = m === 'outfit' ? outfitFullPct(catalog, e as OutfitEntry) : holderPct(catalog, m, e)
    return pct == null || pct < TIER_MAX_PCT.epic
  }).length
}

/**
 * The category picker shared by the character and Explore pages: one card per category. With a
 * character it shows what they have out of the total and how they compare; without one, the
 * category's size and how much of it is rare.
 */
export function MetricTabs({
  catalog,
  selected,
  onSelect,
  character,
  editable,
}: {
  catalog: Catalog
  selected: Metric
  onSelect: (m: Metric) => void
  character?: Character
  editable?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  // On phones the cards are one swipeable row: keep the selected one in view (only the row
  // scrolls, never the page).
  useEffect(() => {
    const row = ref.current
    const card = row?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (!row || !card || row.scrollWidth <= row.clientWidth) return
    const pad = 16
    const left = card.offsetLeft - row.offsetLeft
    if (left - pad < row.scrollLeft) row.scrollTo({ left: left - pad, behavior: 'smooth' })
    else if (left + card.offsetWidth + pad > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: left + card.offsetWidth + pad - row.clientWidth, behavior: 'smooth' })
  }, [selected])

  return (
    <div ref={ref} className="overview" role="tablist" aria-label="Categories">
      {METRICS.map((m) => {
        const total = catalog[m].length
        let value: ReactNode
        let foot: ReactNode
        if (character) {
          const n = ownedCount(character, m, catalog)
          const p = n ? countPercentile(catalog, m, n) : null
          value = (
            <>
              {n} <small>/ {total}</small>
            </>
          )
          foot =
            p != null ? (
              <>
                More than <b>{p}%</b> of characters
              </>
            ) : editable ? (
              'Not filled in yet'
            ) : (
              'None recorded'
            )
        } else {
          value = total.toLocaleString()
          foot = (
            <>
              <b className="rare">{rareCount(catalog, m)}</b> held by under {TIER_MAX_PCT.epic}%
            </>
          )
        }
        return (
          <button
            key={m}
            type="button"
            role="tab"
            className="stat-card"
            aria-selected={selected === m}
            onClick={() => onSelect(m)}
          >
            <span className="label">{METRIC_LABEL[m]}</span>
            <span className="value">{value}</span>
            <span className="foot">{foot}</span>
          </button>
        )
      })}
    </div>
  )
}
