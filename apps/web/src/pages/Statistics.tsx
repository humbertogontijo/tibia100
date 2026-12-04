import { useMemo, useState } from 'react'
import { useData } from '../context/DataContext'
import { topRarestByMetric } from '../lib/compare'
import type { RarityMetric } from '../lib/rarity'
import {
  bazaarRarityTableRowClass,
  bazaarRarityTextClass,
  formatPopulationPct,
} from '../lib/bazaarRarityStyle'

const metrics: { id: RarityMetric; label: string }[] = [
  { id: 'achievement', label: 'Achievements' },
  { id: 'bestiary', label: 'Bestiary' },
  { id: 'bosstiary', label: 'Bosstiary' },
  { id: 'quest', label: 'Quests' },
  { id: 'mount', label: 'Mounts' },
  { id: 'outfit', label: 'Outfits' },
]

export function StatisticsPage() {
  const { rarity, wiki } = useData()
  const [metric, setMetric] = useState<RarityMetric>('achievement')
  const [limit, setLimit] = useState(50)

  const rows = useMemo(() => {
    if (!rarity || !wiki) return []
    return topRarestByMetric(metric, rarity, wiki, limit)
  }, [metric, limit, rarity, wiki])

  return (
    <div className="page">
      <h1>Statistics</h1>
      <p className="lead">
        Rarest catalog entries by population % (lower is rarer).
        {rarity && (
          <>
            {' '}
            Sample size: <strong>{rarity.populationN.toLocaleString()}</strong> characters.
          </>
        )}
      </p>

      <div className="form-grid stats-controls">
        <label>
          Metric
          <select value={metric} onChange={(e) => setMetric(e.target.value as RarityMetric)}>
            {metrics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Top N
          <input
            type="number"
            min={10}
            max={500}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value) || 50)}
          />
        </label>
      </div>

      {!rarity || !wiki ? (
        <p className="muted">Load <code>public/data/</code> assets to see statistics.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Name</th>
                <th className="num">Population</th>
                <th className="num">Holders</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={`${row.metric}:${row.slug}`} className={bazaarRarityTableRowClass(row.populationPct)}>
                  <td className="num muted">{i + 1}</td>
                  <td>
                    <span className={bazaarRarityTextClass(row.populationPct)}>{row.name}</span>
                    <span className="slug-hint">{row.slug}</span>
                  </td>
                  <td className="num">{formatPopulationPct(row.populationPct)}</td>
                  <td className="num">{row.holderCount.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}