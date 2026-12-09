import { useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { SAMPLE_PARTS } from '@tibia100/shared/completion'
import { CharacterCard, RareTile } from '../components/CharacterBits'
import { Radar, type RadarShares } from '../components/Completion'
import { IconArrowRight, IconPlus, IconSearch } from '../components/icons'
import { UpdateDigestList } from '../components/UpdateDigest'
import { holderPct, type AnyEntry, type Catalog, type Metric } from '../data/catalog'
import { useCatalogState } from '../data/CatalogProvider'
import { ObserverPromo } from '../observer/ObserverPromo'
import { BriefPreview, useBriefCharacters } from './Brief'
import { formatCompletion, maxParts, PART_LABEL, PART_UNIT, PARTS, type PartKey } from '../lib/completion'
import type { Owned } from '../lib/insights'
import { fmt, labels, tr, useT } from '../i18n'

/** The landing page. A returning player's own characters come first; the rest is the same for everyone. */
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
  echo: 'blurb.echo',
})

/**
 * The average Char Bazaar character, category by category: what the landing page draws in place
 * of a character. Always all categories: a player's own choice of what counts is for their
 * characters (and so are quest resets). Null when the data file has no score sample.
 */
function useBazaarAverage(catalog: Catalog | null) {
  return useMemo(() => {
    const sample = catalog?.countSample
    if (!catalog || !sample?.length) return null
    const max = maxParts(catalog)
    // The sample has no Echo Warden column yet (see `SAMPLE_PARTS`): the average leaves it out.
    const sum = Object.fromEntries(SAMPLE_PARTS.map((k) => [k, 0])) as Record<PartKey, number>
    for (const row of sample)
      SAMPLE_PARTS.forEach((k, i) => {
        if (max[k] > 0) sum[k] += Math.min(1, (row[i] ?? 0) / max[k])
      })
    const shares = Object.fromEntries(
      PARTS.map((k) => [k, SAMPLE_PARTS.includes(k) ? sum[k] / sample.length : null]),
    ) as RadarShares
    // Tibia Draptor's way: each category to a whole percent, then the average of those.
    const pcts = SAMPLE_PARTS.map((k) => Math.round((shares[k] ?? 0) * 100))
    const ratio = Math.round(pcts.reduce((a, b) => a + b, 0) / pcts.length) / 100
    return { share: shares, shares, ratio, size: sample.length, max }
  }, [catalog])
}

/** How many of your characters the landing page shows before pointing at the account page. */
const HOME_CHARACTERS = 3

function Welcome() {
  const navigate = useNavigate()
  const { catalog } = useCatalogState()
  const [name, setName] = useState('')
  const t = useT()
  const avg = useBazaarAverage(catalog)
  const max = catalog ? (avg?.max ?? maxParts(catalog)) : null
  // Your own characters, most recently updated first: the way back into their lists.
  const mine = useBriefCharacters()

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

      {mine.length > 0 && (
        <section className="home-mine" aria-labelledby="home-mine">
          <div className="row between wrap gap-8">
            <h2 id="home-mine" className="section-title">
              {t('home.yours')}
            </h2>
            <span className="row gap-8">
              {mine.length > HOME_CHARACTERS && (
                <Link to="/account" className="btn btn-sm btn-ghost">
                  {t('home.allYours', { n: mine.length })} <IconArrowRight />
                </Link>
              )}
              <Link to="/add" className="btn btn-sm btn-ghost">
                <IconPlus /> {t('acct.addCharacter')}
              </Link>
            </span>
          </div>
          <div className="char-grid">
            {mine.slice(0, HOME_CHARACTERS).map((c) => (
              <CharacterCard key={c.id} catalog={catalog} character={c} />
            ))}
          </div>
        </section>
      )}

      {catalog && <BriefPreview catalog={catalog} />}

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
                // A returning player is here for their characters above, not the form.
                autoFocus={mine.length === 0}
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

      {catalog?.updates.length ? <UpdateDigestList catalog={catalog} /> : null}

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
