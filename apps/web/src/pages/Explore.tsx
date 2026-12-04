import { useSearchParams } from 'react-router-dom'
import { CategoryPanel } from '../components/CategoryPanel'
import { TierBadge } from '../components/ui'
import { METRIC_LABEL, METRICS, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters } from '../data/characters'
import { TIER_MAX_PCT } from '../lib/rarity'
import { PageSkeleton } from './Character'

export function ExplorePage() {
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  const [params, setParams] = useSearchParams()
  const metric = (METRICS.includes(params.get('cat') as Metric) ? params.get('cat') : 'achievement') as Metric
  const charId = params.get('char') ?? ''
  const character = characters.find((c) => c.id === charId)

  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params)
    if (v) p.set(k, v)
    else p.delete(k)
    setParams(p, { replace: true })
  }

  if (!catalog) return <PageSkeleton />

  const fmt = (d: string | null) =>
    d ? new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '?'

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Explore rarity</h1>
          <p>
            How many characters have each achievement, creature, boss, quest line, outfit and mount, based on every character
            sold on the Char Bazaar from {fmt(catalog.window.from)} to {fmt(catalog.window.to)}.
          </p>
        </div>
        {characters.length > 0 && (
          <label className="field" style={{ minWidth: 220 }}>
            <span className="field-label">Highlight a character</span>
            <select className="select" value={charId} onChange={(e) => set('char', e.target.value)}>
              <option value="">Nobody</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="kpis">
        <div className="card kpi">
          <div className="v">{catalog.characters.toLocaleString()}</div>
          <div className="l">characters sold</div>
        </div>
        <div className="card kpi">
          <div className="v">{catalog.worlds.length}</div>
          <div className="l">worlds</div>
        </div>
        <div className="card kpi">
          <div className="v">{METRICS.reduce((n, m) => n + catalog[m].length, 0).toLocaleString()}</div>
          <div className="l">things tracked</div>
        </div>
        <div className="card kpi">
          <div className="v">{fmt(catalog.generatedAt.slice(0, 10))}</div>
          <div className="l">last updated</div>
        </div>
      </div>

      <div className="tabs" role="tablist" aria-label="Categories">
        {METRICS.map((m) => (
          <button key={m} type="button" role="tab" aria-selected={metric === m} onClick={() => set('cat', m)}>
            {METRIC_LABEL[m]}
            <span className="count">{catalog[m].length}</span>
          </button>
        ))}
      </div>

      <CategoryPanel key={`${metric}:${charId}`} catalog={catalog} metric={metric} character={character} explore />

      <details className="method">
        <summary>How rarity is calculated</summary>
        <ul>
          <li>
            Each finished Char Bazaar auction counts once. A percentage is the share of those characters that had the entry
            when they were sold.
          </li>
          <li>
            Tiers: <TierBadge tier="legendary" /> under {TIER_MAX_PCT.legendary}% · <TierBadge tier="epic" /> under{' '}
            {TIER_MAX_PCT.epic}% · <TierBadge tier="rare" /> under {TIER_MAX_PCT.rare}% · <TierBadge tier="uncommon" /> under{' '}
            {TIER_MAX_PCT.uncommon}% · <TierBadge tier="common" /> the rest.
          </li>
          <li>
            Bestiary means the creature is on the character's bestiary list (killed at least once). Bosstiary means the boss
            was defeated at least once.
          </li>
          <li>
            Some auctions were captured without bestiary, outfit or mount data. Those are left out of that category's
            percentages instead of being counted as “has none”.
          </li>
          <li>
            Store outfits and mounts weren't recorded in older auctions, so they show <TierBadge tier="unknown" /> until enough
            new data arrives.
          </li>
          <li>Bazaar characters skew towards higher levels, so “rare” means rare among characters people pay for.</li>
        </ul>
      </details>
    </div>
  )
}
