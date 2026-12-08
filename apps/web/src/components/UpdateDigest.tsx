/**
 * What the latest game updates added (the catalog's `updates`): per named update, how many
 * achievements, creatures, bosses, quests, outfits, mounts and titles, each list opening on its
 * names.
 */
import { METRIC_LABEL, type Catalog, type Metric, type UpdateDigest } from '../data/catalog'
import { fmtDate, useT } from '../i18n'

type DigestMetric = Metric | 'title'
const ORDER: DigestMetric[] = ['achievement', 'bestiary', 'bosstiary', 'quest', 'outfit', 'mount', 'title']

function nameOf(catalog: Catalog, metric: DigestMetric, key: string): string {
  if (metric === 'title') return catalog.titleIndex.get(key)?.name ?? key
  return catalog.index[metric].get(key)?.name ?? key
}

export function UpdateDigestList({ catalog }: { catalog: Catalog }) {
  const t = useT()
  const updates = catalog.updates ?? []
  return (
    <section className="home-section" aria-labelledby="home-updates">
      <h2 id="home-updates" className="section-title">
        {t('updates.title')}
      </h2>
      <div className="update-list">
        {updates.map((u, i) => (
          <UpdateCard key={u.name} catalog={catalog} update={u} open={i === 0} />
        ))}
      </div>
    </section>
  )
}

function UpdateCard({ catalog, update, open }: { catalog: Catalog; update: UpdateDigest; open: boolean }) {
  const t = useT()
  const lists = ORDER.filter((m) => update.keys[m]?.length)
  return (
    <details className="card card-pad update-card" open={open}>
      <summary>
        <b>{update.name}</b>{' '}
        <span className="muted small">
          {update.version.split('.').slice(0, 2).join('.')} · {fmtDate(`${update.date}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric' })}
        </span>
        <span className="update-counts">
          {lists.map((m) => (
            <span key={m} className="tag">
              {m === 'title' ? t('updates.titlesCap') : METRIC_LABEL[m]} · {update.keys[m]!.length}
            </span>
          ))}
        </span>
      </summary>
      {lists.map((m) => (
        <p key={m} className="small update-names">
          <b>{m === 'title' ? t('updates.titlesCap') : METRIC_LABEL[m]}:</b>{' '}
          {update.keys[m]!.map((k) => nameOf(catalog, m, k)).join(', ')}
        </p>
      ))}
    </details>
  )
}
