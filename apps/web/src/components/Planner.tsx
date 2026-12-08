/**
 * Planning pieces the category lists share: rough trip durations and today's boosted creature and
 * boss.
 */
import { Link } from 'react-router-dom'
import { normalizeLookup, STEP_LABEL, type Catalog } from '../data/catalog'
import { useBoosted } from '../data/boosted'
import type { Character } from '../data/characters'
import { bestiaryPlan, bossPlan } from '../lib/planner'
import { CreatureArt } from './LookSprite'
import { fmt, useT } from '../i18n'

/** A rough duration: minutes under an hour, else hours. */
export function formatHours(h: number): string {
  if (h < 1) return `${Math.max(5, Math.round((h * 60) / 5) * 5)} min`
  if (h < 10) return `${fmt(h, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
  return `${Math.round(h)} h`
}

/** Today's boosted creature and boss, and what each is worth to this character. */
export function BoostedToday({
  catalog,
  character,
  only,
  historyLink = true,
}: {
  catalog: Catalog
  character?: Character
  /** Show just one of the two cards. */
  only?: 'creature' | 'boss'
  /** The "Boosted history" link under the cards; off where the page puts it elsewhere. */
  historyLink?: boolean
}) {
  const fetched = useBoosted()
  const t = useT()
  const boosted = fetched && {
    creature: only === 'boss' ? null : fetched.creature,
    boss: only === 'creature' ? null : fetched.boss,
  }
  if (!boosted || (!boosted.creature && !boosted.boss)) return null
  const creatureKey = boosted.creature ? catalog.byName.bestiary.get(normalizeLookup(boosted.creature)) : undefined
  const bossKey = boosted.boss ? catalog.byName.bosstiary.get(normalizeLookup(boosted.boss)) : undefined
  const creature = creatureKey ? catalog.index.bestiary.get(creatureKey) : undefined
  const boss = bossKey ? catalog.index.bosstiary.get(bossKey) : undefined
  const creatureItem = character && creature ? bestiaryPlan(catalog, character).find((i) => i.key === creature.key) : undefined
  const bossItem = character && boss ? bossPlan(catalog, character).find((i) => i.key === boss.key) : undefined

  return (
    <section className="boosted" aria-label={t('boosted.today')}>
      {boosted.creature && (
        <div className="card boosted-card">
          <span className="plan-sprite">
            {creature ? <CreatureArt metric="bestiary" entry={creature} /> : null}
          </span>
          <div className="grow">
            <span className="eyebrow">{t('boosted.creature')}</span>
            <b>{boosted.creature}</b>
            <span className="muted small">
              {!character
                ? t('boosted.creatureAny')
                : creatureItem
                  ? t('boosted.creatureWorth', { n: creatureItem.gain, effort: creatureItem.effort })
                  : creature
                    ? t('boosted.creatureDone')
                    : t('boosted.notBestiary')}
            </span>
          </div>
        </div>
      )}
      {boosted.boss && (
        <div className="card boosted-card">
          <span className="plan-sprite">
            {boss ? <CreatureArt metric="bosstiary" entry={boss} /> : null}
          </span>
          <div className="grow">
            <span className="eyebrow">{t('boosted.boss')}</span>
            <b>{boosted.boss}</b>
            <span className="muted small">
              {!character
                ? t('boosted.bossAny')
                : bossItem
                  ? t('boosted.bossWorth', { n: bossItem.gain, step: STEP_LABEL.bosstiary[bossItem.to ?? 1]! })
                  : boss
                    ? t('boosted.bossDone')
                    : t('boosted.bossAny')}
            </span>
          </div>
        </div>
      )}
      {historyLink && (
        <Link to="/tools/boosted" className="linkish small boosted-history-link">
          {t('boostHist.link')}
        </Link>
      )}
    </section>
  )
}
