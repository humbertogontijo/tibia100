import { Link } from 'react-router-dom'
import { countPercentile, METRIC_LABEL, type Catalog, type Metric } from '../data/catalog'
import { ownedCount, type Character } from '../data/characters'
import { rarestOwned, type Owned } from '../lib/insights'
import { formatPct, tierOf } from '../lib/rarity'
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
          const n = ownedCount(character, m)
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
          {sub ?? METRIC_LABEL[item.metric]} · {formatPct(item.pct)}
        </div>
      </div>
      <TierBadge tier={tier} />
    </div>
  )
}
