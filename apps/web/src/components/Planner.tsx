import { useMemo, useState } from 'react'
import { normalizeLookup, STEP_LABEL, type Catalog, type Metric } from '../data/catalog'
import { useBoosted } from '../data/boosted'
import { useCountResets } from '../data/prefs'
import type { Character } from '../data/characters'
import {
  achievementPlan,
  animusPlan,
  bestiaryPlan,
  bossPlan,
  byValue,
  echoPlan,
  huntingAreas,
  mountPlan,
  outfitPlan,
  questPlan,
  titlePlan,
  type Completion,
  type PartKey,
  type HuntingArea,
  type PlanItem,
} from '../lib/completion'
import { blockedAchievements } from '../lib/questChoices'
import { formatPct } from '../lib/rarity'
import { creatureSprites } from '../lib/sprites'
import { openRowProps, useOpenEntry } from './EntryDetails'
import { IconPlus } from './icons'
import { Segmented, Sprite } from './ui'
import { fmt, labels, tr, useLang, useT } from '../i18n'

type Section = 'bestiary' | 'bosstiary' | 'achievement' | 'title' | 'echo' | 'animus' | 'quest' | 'outfit' | 'mount'
type Sort = 'value' | 'points' | 'quick'

const SECTION_LABEL: Record<Section, string> = labels({
  bestiary: 'section.bestiary',
  bosstiary: 'section.bosstiary',
  achievement: 'section.achievement',
  title: 'section.title',
  echo: 'section.echo',
  animus: 'section.animus',
  quest: 'section.quest',
  outfit: 'section.outfit',
  mount: 'section.mount',
})
/** Sections without time estimates: ranked by how common (likely easy) and by points. */
const BY_COMMON: Section[] = ['achievement', 'echo', 'animus', 'quest', 'outfit', 'mount']
/** Sections where each item is a plain count (one title, one mount…): no "+N" and no points sort. */
const COUNTED: Section[] = ['title', 'animus', 'quest', 'outfit', 'mount']
/** What's left in a section, in its own unit. */
const SECTION_UNIT: Record<Section, string> = labels({
  bestiary: 'sectionUnit.charm',
  bosstiary: 'sectionUnit.boss',
  achievement: 'sectionUnit.points',
  title: 'partUnit.titles',
  echo: 'sectionUnit.charm',
  animus: 'partUnit.animus',
  quest: 'partUnit.quests',
  outfit: 'partUnit.outfits',
  mount: 'partUnit.mounts',
})

const SECTION_HELP: Partial<Record<Section, string>> = labels({
  achievement: 'sectionHelp.achievement',
  title: 'sectionHelp.title',
  echo: 'sectionHelp.echo',
  animus: 'sectionHelp.animus',
  quest: 'sectionHelp.quest',
  outfit: 'sectionHelp.outfit',
  mount: 'sectionHelp.mount',
})

const PAGE = 12

/** The planner sections under each category tab (Echo Wardens add to the bestiary's charm points). */
const PART_SECTIONS: Record<PartKey, Section[]> = {
  charm: ['bestiary', 'echo'],
  boss: ['bosstiary'],
  achievements: ['achievement'],
  titles: ['title'],
  quests: ['quest'],
  outfits: ['outfit'],
  mounts: ['mount'],
  animus: ['animus'],
}

/**
 * "What should I do next?" for one category: everything missing, ranked. Bestiary and bosses by
 * points per rough hour of hunting, achievements by how many characters have them (common ones are
 * usually easy), titles with the ones the character's data already proves on top.
 */
export function Planner({
  catalog,
  character,
  completion,
  part,
  editable,
  onAddTitles,
}: {
  catalog: Catalog
  character: Character
  completion: Completion
  part: PartKey
  editable: boolean
  onAddTitles?: (keys: string[]) => void
}) {
  const sections = PART_SECTIONS[part]
  const [picked, setSection] = useState<Section>(sections[0]!)
  const section = sections.includes(picked) ? picked : sections[0]!
  const [sort, setSort] = useState<Sort>('value')
  const [shown, setShown] = useState(PAGE)
  const [resets, setResets] = useCountResets()
  const lang = useLang()
  const t = useT()
  const blockedCount = useMemo(
    () => (part === 'achievements' ? blockedAchievements(catalog, character.achievement).size : 0),
    [catalog, character, part],
  )

  const plans = useMemo(
    () => ({
      bestiary: part === 'charm' ? bestiaryPlan(catalog, character) : [],
      bosstiary: part === 'boss' ? bossPlan(catalog, character) : [],
      achievement: part === 'achievements' ? achievementPlan(catalog, character, resets) : [],
      title: part === 'titles' ? titlePlan(catalog, character, completion) : [],
      echo: part === 'charm' ? echoPlan(catalog, character) : [],
      animus: part === 'animus' ? animusPlan(catalog, character) : [],
      quest: part === 'quests' ? questPlan(catalog, character) : [],
      outfit: part === 'outfits' ? outfitPlan(catalog, character) : [],
      mount: part === 'mounts' ? mountPlan(catalog, character) : [],
    }),
    // `lang`: the items carry translated text.
    [catalog, character, completion, part, resets, lang],
  )
  const [byArea, setByArea] = useState(false)
  const areas = useMemo(() => {
    const list = huntingAreas(plans.bestiary)
    if (sort === 'points') return [...list].sort((a, b) => b.gain - a.gain)
    if (sort === 'quick') return [...list].sort((a, b) => a.hours - b.hours)
    return list
  }, [plans.bestiary, sort])
  const likely = part === 'titles' ? plans.title.filter((t) => t.likely) : []
  const profileTitles = completion.fromProfile.titles ? completion.counts.titles : null

  const items = useMemo(() => {
    const list = [...plans[section]]
    if (section === 'title') return list
    if (BY_COMMON.includes(section)) {
      const ready = (i: PlanItem) => (section === 'animus' && i.ready ? 1 : 0)
      return list.sort((a, b) =>
        sort === 'points'
          ? b.gain - a.gain || (b.pct ?? 0) - (a.pct ?? 0)
          : section === 'echo'
            ? b.gain - a.gain
            : ready(b) - ready(a) || (b.pct ?? -1) * b.gain - (a.pct ?? -1) * a.gain || b.gain - a.gain,
      )
    }
    return list.sort((a, b) =>
      sort === 'points' ? b.gain - a.gain || byValue(a, b) : sort === 'quick' ? (a.hours ?? 1e9) - (b.hours ?? 1e9) : byValue(a, b),
    )
  }, [plans, section, sort])

  // Achievements and titles can count from the tibia.com totals, so what's left comes from the score.
  const left = (s: Section) =>
    s === 'title'
      ? completion.max.titles - completion.have.titles
      : s === 'achievement'
        ? completion.max.achievements - completion.have.achievements
        : plans[s].reduce((n, i) => n + i.gain, 0)

  return (
    <div className="stack gap-24">
      {likely.length > 0 && (
        <div className="banner banner-accent">
          <span className="grow">
            {profileTitles != null ? (
              tr('planner.likelyProfile', {
                titles: <b>{t('planner.unlockedTitles', { n: profileTitles })}</b>,
                n: <b>{likely.length}</b>,
                names: likely.slice(0, 3).map((x) => x.name).join(', ') + (likely.length > 3 ? ', …' : ''),
              })
            ) : (
              tr('planner.likely', {
                titles: <b>{t('planner.titlesN', { n: likely.length })}</b>,
                names: likely.slice(0, 3).map((x) => x.name).join(', ') + (likely.length > 3 ? ', …' : ''),
              })
            )}
          </span>
          {editable && onAddTitles && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => onAddTitles(likely.map((t) => t.key))}>
              <IconPlus /> {profileTitles != null ? t('planner.markThem') : t('planner.addThem')}
            </button>
          )}
        </div>
      )}

      <section className="stack gap-12">
        <div className="row between wrap gap-8">
          <h2 className="section-title">{t('planner.whatsLeft')}</h2>
          {!COUNTED.includes(section) && (
            <Segmented
              label={t('planner.sort')}
              value={sort}
              onChange={(s) => {
                setSort(s)
                setShown(PAGE)
              }}
              options={
                BY_COMMON.includes(section)
                  ? [
                      { value: 'value', label: section === 'echo' ? t('planner.biggestBonus') : t('planner.mostCommon') },
                      { value: 'points', label: t('planner.mostPoints') },
                    ]
                  : [
                      { value: 'value', label: t('planner.bestValue') },
                      { value: 'points', label: t('planner.mostPoints') },
                      { value: 'quick', label: t('planner.quickest') },
                    ]
              }
            />
          )}
        </div>
        {sections.length > 1 && (
        <div className="plan-tabs" role="tablist" aria-label={t('planner.list')}>
          {sections.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={section === s}
              onClick={() => {
                setSection(s)
                setShown(PAGE)
                if (BY_COMMON.includes(s)) setSort('value')
              }}
            >
              <span>{SECTION_LABEL[s]}</span>
              <small>{t('planner.left', { n: left(s), unit: SECTION_UNIT[s] })}</small>
            </button>
          ))}
        </div>
        )}

        {section === 'achievement' && (
          <label className="toggle">
            <input type="checkbox" checked={resets} onChange={(e) => setResets(e.target.checked)} />
            <span>
              {t('planner.countResets')}
              <span className="muted small" style={{ display: 'block' }}>
                {t('planner.resetsHelp')}
                {blockedCount > 0 ? ` ${t('planner.resetsHidden', { n: blockedCount })}` : ''}
              </span>
            </span>
          </label>
        )}

        {section === 'bestiary' && (
          <Segmented
            label={t('planner.group')}
            value={byArea ? 'area' : 'creature'}
            onChange={(v) => {
              setByArea(v === 'area')
              setShown(PAGE)
            }}
            options={[
              { value: 'creature', label: t('planner.byCreature') },
              { value: 'area', label: t('planner.byArea') },
            ]}
          />
        )}

        {section === 'bestiary' && byArea ? (
          <ol className="plan-list card">
            {areas.slice(0, shown).map((a) => (
              <AreaRow key={a.place} area={a} />
            ))}
          </ol>
        ) : items.length === 0 ? (
          <div className="empty card">
            <h3>{t('planner.nothingLeft')}</h3>
            <p>{t('planner.everyPoint', { section: SECTION_LABEL[section].toLowerCase() })}</p>
          </div>
        ) : (
          <ol className="plan-list card">
            {items.slice(0, shown).map((i) => (
              <PlanRow key={i.key} item={i} likely={'likely' in i && Boolean(i.likely)} />
            ))}
          </ol>
        )}
        {(section === 'bestiary' && byArea ? areas.length : items.length) > shown && (
          <button type="button" className="btn" style={{ alignSelf: 'center' }} onClick={() => setShown((n) => n + PAGE * 2)}>
            {t('planner.showMore', { n: (section === 'bestiary' && byArea ? areas.length : items.length) - shown })}
          </button>
        )}
        <p className="muted small">
          {section === 'bestiary' && byArea
            ? t('planner.byAreaHelp')
            : section === 'bestiary' || section === 'bosstiary'
              ? t('planner.bestValueHelp')
              : SECTION_HELP[section]}
        </p>
      </section>
    </div>
  )
}

/** The catalog list a plan item's details live in (titles have none). */
const KIND_METRIC: Partial<Record<PlanItem['kind'], Metric>> = {
  bestiary: 'bestiary',
  echo: 'bestiary',
  animus: 'bestiary',
  bosstiary: 'bosstiary',
  achievement: 'achievement',
  quest: 'quest',
  outfit: 'outfit',
  mount: 'mount',
}

function PlanRow({ item, likely }: { item: PlanItem; likely: boolean }) {
  const openEntry = useOpenEntry()
  const t = useT()
  const metric = KIND_METRIC[item.kind]
  const creature = item.kind === 'bestiary' || item.kind === 'bosstiary' || item.kind === 'echo' || item.kind === 'animus'
  const stepText =
    item.kind === 'bosstiary' && item.to != null
      ? `${item.from == null ? t('planner.notKilled') : STEP_LABEL.bosstiary[item.from]} → ${STEP_LABEL.bosstiary[item.to]}`
      : item.kind === 'bestiary' && item.from != null
        ? t('planner.at', { step: STEP_LABEL.bestiary[item.from]! })
        : null
  return (
    <li className="plan-row" {...openRowProps(openEntry && metric ? () => openEntry({ metric, key: item.key }) : null)}>
      {creature && (
        <span className="plan-sprite">
          <Sprite src={creatureSprites({ key: item.key, name: item.name, img: item.img })} alt={item.name} />
        </span>
      )}
      <div className="grow" style={{ minWidth: 0 }}>
        <div className="plan-name">
          <b>{item.name}</b>
          {item.note && <span className="tag">{item.note}</span>}
          {likely && <span className="tag tag-ok">{t('planner.likelyYours')}</span>}
        </div>
        <div className="plan-meta">
          {[
            stepText,
            item.effort,
            item.kind !== 'bestiary' && item.kind !== 'bosstiary' && item.kind !== 'achievement' && item.pct != null ? t('card.pctOfChars', { pct: formatPct(item.pct) }) : null,
            item.loc?.length && item.kind !== 'echo' && item.kind !== 'animus' ? item.loc.join(', ') : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      {!COUNTED.includes(item.kind as Section) && <span className="gain">+{fmt(item.gain)}</span>}
    </li>
  )
}

function AreaRow({ area }: { area: HuntingArea }) {
  const t = useT()
  return (
    <li className="plan-row area-row">
      <details>
        <summary>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="plan-name">
              <b>{area.place}</b>
              <span className="tag">{t('planner.creatures', { n: area.items.length })}</span>
            </div>
            <div className="plan-meta">
              {t('planner.hunting', { time: formatHours(area.hours) })} · {area.items.map((i) => i.name).join(', ')}
            </div>
          </div>
          <span className="gain">+{fmt(area.gain)}</span>
        </summary>
        <ol className="plan-list area-items">
          {area.items.map((i) => (
            <PlanRow key={i.key} item={i} likely={false} />
          ))}
        </ol>
      </details>
    </li>
  )
}

function formatHours(h: number): string {
  if (h < 1) return `${Math.max(5, Math.round((h * 60) / 5) * 5)} min`
  if (h < 10) return `${fmt(h, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} h`
  return `${Math.round(h)} h`
}

/** Today's boosted creature and boss, and what each is worth to this character. */
export function BoostedToday({
  catalog,
  character,
  only,
}: {
  catalog: Catalog
  character?: Character
  /** Show just one of the two cards. */
  only?: 'creature' | 'boss'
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
            <Sprite src={creature ? creatureSprites(creature) : null} alt={boosted.creature} />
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
            <Sprite src={boss ? creatureSprites(boss) : null} alt={boosted.boss} />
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
    </section>
  )
}
