/**
 * Planning pieces the category lists share: rough trip durations and today's boosted monster and
 * boss.
 */
import { normalizeLookup, STEP_LABEL, type Catalog } from '../data/catalog'
import { useBoosted } from '../data/boosted'
import type { Character } from '../data/characters'
import { bestiaryPlan, bossPlan } from '../lib/planner'
import { BoostedHistoryLink } from './BoostedHistory'
import { MonsterArt } from './LookSprite'
import { MonsterMapLink } from './map/MapDialog'
import { useT } from '../i18n'

export { formatHours } from '../lib/planner'

/** Today's boosted monster and boss, and what each is worth to this character. */
export function BoostedToday({
  catalog,
  character,
  historyLink = true,
}: {
  catalog: Catalog
  character?: Character
  /** The "Boosted history" link under the cards; off where the page puts it elsewhere. */
  historyLink?: boolean
}) {
  const fetched = useBoosted()
  const t = useT()
  const boosted = fetched
  if (!boosted || (!boosted.creature && !boosted.boss)) return null
  const monsterKey = boosted.creature ? catalog.byName.bestiary.get(normalizeLookup(boosted.creature)) : undefined
  const bossKey = boosted.boss ? catalog.byName.bosstiary.get(normalizeLookup(boosted.boss)) : undefined
  const monster = monsterKey ? catalog.index.bestiary.get(monsterKey) : undefined
  const boss = bossKey ? catalog.index.bosstiary.get(bossKey) : undefined
  const monsterItem = character && monster ? bestiaryPlan(catalog, character).find((i) => i.key === monster.key) : undefined
  const bossItem = character && boss ? bossPlan(catalog, character).find((i) => i.key === boss.key) : undefined

  return (
    <section className="boosted" aria-label={t('boosted.today')}>
      {boosted.creature && (
        <div className="card boosted-card">
          <span className="plan-sprite">
            {monster ? <MonsterArt metric="bestiary" entry={monster} /> : null}
          </span>
          <div className="grow">
            <span className="eyebrow">{t('boosted.monster')}</span>
            <b>{boosted.creature}</b>
            <span className="muted small">
              {!character
                ? t('boosted.monsterAny')
                : monsterItem
                  ? t('boosted.monsterWorth', { n: monsterItem.gain, effort: monsterItem.effort })
                  : monster
                    ? t('boosted.monsterDone')
                    : t('boosted.notBestiary')}
            </span>
            {monster && <MonsterMapLink monster={monster.key} />}
          </div>
        </div>
      )}
      {boosted.boss && (
        <div className="card boosted-card">
          <span className="plan-sprite">
            {boss ? <MonsterArt metric="bosstiary" entry={boss} /> : null}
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
            {boss && <MonsterMapLink monster={boss.key} />}
          </div>
        </div>
      )}
      {historyLink && <BoostedHistoryLink catalog={catalog} className="linkish small boosted-history-link" />}
    </section>
  )
}
