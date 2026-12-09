/**
 * Every boosted creature and boss the Worker has recorded, newest first, with a name search
 * that also says how often and when last a creature was boosted. It opens in a dialog from
 * `BoostedHistoryLink`, so the page it's linked from stays put.
 */
import { useMemo, useState } from 'react'
import { normalizeLookup, type Catalog } from '../data/catalog'
import { boostTally, useBoostedHistory, type BoostedDay } from '../data/boostedHistory'
import { fmtDate, useT } from '../i18n'
import { CreatureArt } from './LookSprite'
import { Dialog } from './ui'

const PAGE = 60

function Creature({ catalog, metric, name }: { catalog: Catalog; metric: 'bestiary' | 'bosstiary'; name: string | null }) {
  if (!name) return <span className="muted">—</span>
  const key = catalog.byName[metric].get(normalizeLookup(name))
  const entry = key ? catalog.index[metric].get(key) : undefined
  return (
    <span className="boost-cell">
      <span className="plan-sprite small-sprite">{entry ? <CreatureArt metric={metric} entry={entry} /> : null}</span>
      {name}
    </span>
  )
}

const dateText = (d: string) => fmtDate(`${d}T12:00:00Z`, { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' })

export function BoostedHistory({ catalog }: { catalog: Catalog }) {
  const t = useT()
  const { days, failed } = useBoostedHistory()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const q = normalizeLookup(query.trim())

  const tallies = useMemo(
    () => (days ? { creature: boostTally(days, 'creature'), boss: boostTally(days, 'boss') } : null),
    [days],
  )
  const rows = useMemo(() => {
    const newest = [...(days ?? [])].reverse()
    if (!q) return newest
    const hit = (n: string | null) => !!n && normalizeLookup(n).includes(q)
    return newest.filter((d) => hit(d.creature) || hit(d.boss))
  }, [days, q])

  if (!days) return <p className="muted">{t('common.loading')}</p>
  if (failed) return <p className="muted">{t('boostHist.failed')}</p>
  if (!days.length) return <p className="muted">{t('boostHist.empty')}</p>

  const matches = q
    ? (['creature', 'boss'] as const).flatMap((kind) =>
        [...tallies![kind]].filter(([name]) => normalizeLookup(name).includes(q)).map(([name, v]) => ({ kind, name, ...v })),
      )
    : []

  return (
    <div className="boost-history">
      <p className="muted small">{t('boostHist.since', { date: dateText(days[0]!.date), n: days.length })}</p>
      <input
        className="input"
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE)
        }}
        placeholder={t('boostHist.search')}
        aria-label={t('boostHist.search')}
      />
      {matches.length > 0 && matches.length <= 6 && (
        <ul className="boost-tally">
          {matches.map((m) => (
            <li key={`${m.kind}:${m.name}`}>
              <b>{m.name}</b> {t('boostHist.tally', { n: m.n, date: dateText(m.last) })}
            </li>
          ))}
        </ul>
      )}
      <table className="boost-table">
        <thead>
          <tr>
            <th>{t('boostHist.date')}</th>
            <th>{t('boostHist.creature')}</th>
            <th>{t('boostHist.boss')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, shown).map((d: BoostedDay) => (
            <tr key={d.date}>
              <td className="muted small">{dateText(d.date)}</td>
              <td>
                <Creature catalog={catalog} metric="bestiary" name={d.creature} />
              </td>
              <td>
                <Creature catalog={catalog} metric="bosstiary" name={d.boss} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="muted">{t('boostHist.none')}</p>}
      {rows.length > shown && (
        <button className="btn" onClick={() => setShown((n) => n + PAGE)}>
          {t('boostHist.more', { n: rows.length - shown })}
        </button>
      )}
    </div>
  )
}

/** "Boosted history": opens the history in a dialog. The data loads on the first opening. */
export function BoostedHistoryLink({ catalog, className = 'linkish small' }: { catalog: Catalog; className?: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {t('boostHist.link')}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('tools.boosted')} wide>
        <BoostedHistory catalog={catalog} />
      </Dialog>
    </>
  )
}
