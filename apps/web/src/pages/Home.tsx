import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { partRatio, weightedScore, type CompletionParts } from '@tibia100/shared/completion'
import { RareTile } from '../components/CharacterBits'
import { Radar, type RadarShares } from '../components/Completion'
import { IconArrowRight, IconSearch } from '../components/icons'
import { BoostedToday } from '../components/Planner'
import { holderPct, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { ObserverPromo } from '../observer/ObserverPromo'
import { AXES, AXIS_PARTS, COMPLETION_PARTS, formatCompletion, maxEchoPoints, maxParts, PART_LABEL, PART_UNIT, PARTS, type PartKey } from '../lib/completion'
import type { Owned } from '../lib/insights'
import { fmt, labels, tr, useT } from '../i18n'

/** The landing page. Saved characters live in the top bar's character menu. */
export function HomePage() {
  return <Welcome />
}

const PART_BLURB: Record<PartKey, string> = labels({
  charm: 'blurb.charm',
  boss: 'blurb.boss',
  achievements: 'blurb.achievements',
  titles: 'blurb.titles',
  quests: 'blurb.quests',
  outfits: 'blurb.outfits',
  mounts: 'blurb.mounts',
  animus: 'blurb.animus',
})

/**
 * The average Char Bazaar character, category by category: what the landing page draws in place
 * of a character. Always all categories: a player's own choice of what counts is for their
 * characters (and so are quest resets). Null when the data file has no score sample.
 */
function useBazaarAverage(catalog: Catalog | null) {
  return useMemo(() => {
    const sample = catalog?.scoreSample
    if (!catalog || !sample?.length) return null
    const max = maxParts(catalog)
    // Auctions don't show Echo Wardens, so the sample's charm points are bestiary entries only.
    const sampleMax = { ...max, charm: max.charm - maxEchoPoints(catalog) }
    const sum = Object.fromEntries(COMPLETION_PARTS.map((k) => [k, 0])) as Record<PartKey, number>
    for (const row of sample) {
      const have = Object.fromEntries(COMPLETION_PARTS.map((k, i) => [k, row[i] ?? 0])) as CompletionParts
      for (const k of COMPLETION_PARTS) sum[k] += partRatio(have, sampleMax, k)
    }
    const share = Object.fromEntries(COMPLETION_PARTS.map((k) => [k, sum[k] / sample.length])) as Record<PartKey, number>
    const shares = Object.fromEntries(
      AXES.map((a) => [a, AXIS_PARTS[a].reduce((n, k) => n + share[k], 0) / AXIS_PARTS[a].length]),
    ) as RadarShares
    const ratio = weightedScore((k) => share[k])
    return { share, shares, ratio, size: sample.length, max }
  }, [catalog])
}

function Welcome() {
  const navigate = useNavigate()
  const { catalog } = useCatalogState()
  const [name, setName] = useState('')
  const t = useT()
  const avg = useBazaarAverage(catalog)
  const max = catalog ? (avg?.max ?? maxParts(catalog)) : null

  function submit(e: FormEvent) {
    e.preventDefault()
    navigate(name.trim() ? `/add?name=${encodeURIComponent(name.trim())}` : '/add')
  }

  const showcase = useMemo(() => {
    if (!catalog) return []
    const pick = (metric: Metric, n: number): Owned[] =>
      (catalog[metric] as AnyEntry[])
        .map((entry) => ({ metric, entry, pct: holderPct(catalog, metric, entry) }))
        .filter((x) => x.pct != null && x.pct > 0)
        .sort((a, b) => a.pct! - b.pct!)
        .slice(0, n)
    return [...pick('achievement', 4), ...pick('bosstiary', 2), ...pick('bestiary', 2)]
  }, [catalog])

  return (
    <div>
      <header className="char-head">
        <h1>{t('home.title')}</h1>
      </header>

      <section className="card completion" aria-label={t('home.howComplete')}>
        <div className="completion-main">
          {avg ? (
            <Radar shares={avg.shares} size={248} labels title={t('home.avgChar')} />
          ) : (
            <div className="skeleton home-radar-skeleton" aria-hidden />
          )}
          <div className="completion-score">
            <span className="eyebrow">{t('home.avg')}</span>
            <div className="completion-pct">{avg ? formatCompletion(avg.ratio) : '–'}</div>
            <div className="completion-sub">
              {avg ? (
                tr('home.avgSub', { n: <b>{fmt(avg.size)}</b> })
              ) : (
                t('home.intro')
              )}
            </div>
            <form className="finder home-finder" onSubmit={submit} role="search">
              <label className="sr-only" htmlFor="finder-name">
                {t('home.charName')}
              </label>
              <input
                id="finder-name"
                className="input"
                placeholder={t('home.yourName')}
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                autoFocus
              />
              <button type="submit" className="btn btn-primary btn-lg">
                <IconSearch /> <span className="hide-mobile">{t('home.find')}</span>
              </button>
            </form>
            <div className="completion-sub muted small">{t('home.stored')}</div>
          </div>
        </div>

        {max && (
          <div className="completion-parts" aria-label={t('tabs.categories')}>
            {PARTS.map((k) => {
              const f = avg?.share[k]
              return (
                <div key={k} className={`part part-${k}`}>
                  <div className="row between gap-8">
                    <span className="part-label">{PART_LABEL[k]}</span>
                    {f != null && (
                      <span className="part-pct" title={t('home.avg')}>
                        {fmt(Math.floor(f * 1000) / 10)}%
                      </span>
                    )}
                  </div>
                  <div className="part-bar" aria-hidden>
                    <span style={{ width: `${Math.min(100, (f ?? 0) * 100)}%` }} />
                  </div>
                  <div className="part-foot">
                    <span className="num">
                      {fmt(max[k])} {PART_UNIT[k]}
                    </span>
                    <span>{PART_BLURB[k]}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
        <p className="completion-formula">
          {t('home.scoreNote')} <Link to="/about">{t('layout.howScore')}</Link>
        </p>
      </section>

      <p className="home-how">
        {t('home.howLine')} <Link to="/about">{t('nav.about')}</Link>
      </p>

      <ObserverPromo className="home-section" />

      {catalog && (
        <section className="home-section">
          <BoostedToday catalog={catalog} />
        </section>
      )}

      {showcase.length > 0 && (
        <section className="home-section" aria-labelledby="home-rare">
          <div className="row between wrap gap-8">
            <h2 id="home-rare" className="section-title">
              {t('home.rarest')}
            </h2>
            <Link to="/explore" className="row gap-4 small">
              {t('home.exploreAll')} <IconArrowRight />
            </Link>
          </div>
          <div className="home-rare-grid">
            {showcase.map((item) => (
              <RareTile key={`${item.metric}:${item.entry.key}`} item={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
