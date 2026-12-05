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

type Section = 'bestiary' | 'bosstiary' | 'achievement' | 'title' | 'echo' | 'animus' | 'quest' | 'outfit' | 'mount'
type Sort = 'value' | 'points' | 'quick'

const SECTION_LABEL: Record<Section, string> = {
  bestiary: 'Bestiary',
  bosstiary: 'Bosses',
  achievement: 'Achievements',
  title: 'Titles',
  echo: 'Echo Wardens',
  animus: 'Animus',
  quest: 'Quests',
  outfit: 'Outfits',
  mount: 'Mounts',
}
/** Sections without time estimates: ranked by how common (likely easy) and by points. */
const BY_COMMON: Section[] = ['achievement', 'echo', 'animus', 'quest', 'outfit', 'mount']
/** Sections where each item is a plain count (one title, one mount…): no "+N" and no points sort. */
const COUNTED: Section[] = ['title', 'animus', 'quest', 'outfit', 'mount']
/** What's left in a section, in its own unit. */
const SECTION_UNIT: Record<Section, string> = {
  bestiary: 'charm pts',
  bosstiary: 'boss pts',
  achievement: 'points',
  title: 'titles',
  echo: 'charm pts',
  animus: 'masteries',
  quest: 'quest lines',
  outfit: 'outfits & addons',
  mount: 'mounts',
}

const SECTION_HELP: Partial<Record<Section, string>> = {
  achievement: 'Achievements most characters on the Char Bazaar have tend to be the easy ones, so those come first.',
  title: 'Titles marked "Likely yours" are proven by what you have filled in. Check them in game before adding.',
  echo: 'Each creature’s first Echo Warden gives a one-time charm point bonus. Wardens spawn more often for completed entries.',
  animus:
    'Animus Masteries drop from creatures whose bestiary entry is complete, so those come first, then the ones most characters have.',
  quest: 'Quest lines most characters have come first: common usually means easy.',
  outfit: 'What each outfit still needs, the ones most characters have complete first.',
  mount: 'Mounts most characters have come first: common usually means easy.',
}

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
    [catalog, character, completion, part, resets],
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
      const ready = (i: PlanItem) => (section === 'animus' && i.effort.startsWith('Entry complete') ? 1 : 0)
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
      {part === 'charm' && <BoostedToday catalog={catalog} character={character} only="creature" />}
      {part === 'boss' && <BoostedToday catalog={catalog} character={character} only="boss" />}

      {likely.length > 0 && (
        <div className="banner banner-accent">
          <span className="grow">
            {profileTitles != null ? (
              <>
                Tibia.com shows <b>{profileTitles} unlocked titles</b>, and they already count in your score. It doesn't
                say which ones, so the plan can't tell what's left until you mark them. Your data points to{' '}
                <b>{likely.length}</b> ({likely.slice(0, 3).map((t) => t.name).join(', ')}
                {likely.length > 3 ? ', …' : ''}).
              </>
            ) : (
              <>
                Your data says you probably already have{' '}
                <b>
                  {likely.length} {likely.length === 1 ? 'title' : 'titles'}
                </b>{' '}
                ({likely.slice(0, 3).map((t) => t.name).join(', ')}
                {likely.length > 3 ? ', …' : ''}). Add them to count them in your score.
              </>
            )}
          </span>
          {editable && onAddTitles && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => onAddTitles(likely.map((t) => t.key))}>
              <IconPlus /> {profileTitles != null ? 'Mark them' : 'Add them'}
            </button>
          )}
        </div>
      )}

      <section className="stack gap-12">
        <div className="row between wrap gap-8">
          <h2 className="section-title">What's left, best first</h2>
          {!COUNTED.includes(section) && (
            <Segmented
              label="Sort"
              value={sort}
              onChange={(s) => {
                setSort(s)
                setShown(PAGE)
              }}
              options={
                BY_COMMON.includes(section)
                  ? [
                      { value: 'value', label: section === 'echo' ? 'Biggest bonus' : 'Most common' },
                      { value: 'points', label: 'Most points' },
                    ]
                  : [
                      { value: 'value', label: 'Best value' },
                      { value: 'points', label: 'Most points' },
                      { value: 'quick', label: 'Quickest' },
                    ]
              }
            />
          )}
        </div>
        {sections.length > 1 && (
        <div className="plan-tabs" role="tablist" aria-label="List">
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
              <small>
                {left(s).toLocaleString()} {SECTION_UNIT[s]} left
              </small>
            </button>
          ))}
        </div>
        )}

        {section === 'achievement' && (
          <label className="toggle">
            <input type="checkbox" checked={resets} onChange={(e) => setResets(e.target.checked)} />
            <span>
              Count quest resets
              <span className="muted small" style={{ display: 'block' }}>
                Djinn War, Secret Service, Dreamer's Challenge, In Service of Yalahar and Jack to the Future make you
                pick a side. Oblivis can reset them (100kk, down to 50kk) so you can take the others. Off: the score
                counts one side each{blockedCount > 0 ? `, and the ${blockedCount} achievements on sides you didn't take are hidden` : ''}.
              </span>
            </span>
          </label>
        )}

        {section === 'bestiary' && (
          <Segmented
            label="Group"
            value={byArea ? 'area' : 'creature'}
            onChange={(v) => {
              setByArea(v === 'area')
              setShown(PAGE)
            }}
            options={[
              { value: 'creature', label: 'By creature' },
              { value: 'area', label: 'By area' },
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
            <h3>Nothing left here</h3>
            <p>Every point in {SECTION_LABEL[section].toLowerCase()} is yours.</p>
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
            Show more ({(section === 'bestiary' && byArea ? areas.length : items.length) - shown} left)
          </button>
        )}
        <p className="muted small">
          {section === 'bestiary' && byArea
            ? 'By area answers “if I go there, what can I finish?”: the creatures TibiaWiki lists in each place, counted as one trip, so places with several unfinished creatures rise. A creature can appear under more than one place.'
            : section === 'bestiary' || section === 'bosstiary'
              ? 'Best value ranks each creature by points per hour of hunting, counting its own trip there, using rough kill speeds per difficulty. Treat it as a starting order, not a promise.'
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
  const metric = KIND_METRIC[item.kind]
  const creature = item.kind === 'bestiary' || item.kind === 'bosstiary' || item.kind === 'echo' || item.kind === 'animus'
  const stepText =
    item.kind === 'bosstiary' && item.to != null
      ? `${item.from == null ? 'Not killed' : STEP_LABEL.bosstiary[item.from]} → ${STEP_LABEL.bosstiary[item.to]}`
      : item.kind === 'bestiary' && item.from != null
        ? `At ${STEP_LABEL.bestiary[item.from]}`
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
          {likely && <span className="tag tag-ok">Likely yours</span>}
        </div>
        <div className="plan-meta">
          {[
            stepText,
            item.effort,
            item.kind !== 'bestiary' && item.kind !== 'bosstiary' && item.kind !== 'achievement' && item.pct != null ? `${formatPct(item.pct)} of characters` : null,
            item.loc?.length && item.kind !== 'echo' && item.kind !== 'animus' ? item.loc.join(', ') : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      {!COUNTED.includes(item.kind as Section) && <span className="gain">+{item.gain.toLocaleString()}</span>}
    </li>
  )
}

function AreaRow({ area }: { area: HuntingArea }) {
  return (
    <li className="plan-row area-row">
      <details>
        <summary>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="plan-name">
              <b>{area.place}</b>
              <span className="tag">{area.items.length} creatures</span>
            </div>
            <div className="plan-meta">{formatHours(area.hours)} of hunting, roughly · {area.items.map((i) => i.name).join(', ')}</div>
          </div>
          <span className="gain">+{area.gain.toLocaleString()}</span>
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
  if (h < 10) return `${h.toFixed(1)} h`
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
    <section className="boosted" aria-label="Boosted today">
      {boosted.creature && (
        <div className="card boosted-card">
          <span className="plan-sprite">
            <Sprite src={creature ? creatureSprites(creature) : null} alt={boosted.creature} />
          </span>
          <div className="grow">
            <span className="eyebrow">Boosted creature today</span>
            <b>{boosted.creature}</b>
            <span className="muted small">
              {!character
                ? 'Extra experience and loot until server save.'
                : creatureItem
                  ? `Worth +${creatureItem.gain} charm points when you finish it (${creatureItem.effort}).`
                  : creature
                    ? 'Already finished in your bestiary.'
                    : 'Not a bestiary creature.'}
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
            <span className="eyebrow">Boosted boss today</span>
            <b>{boosted.boss}</b>
            <span className="muted small">
              {!character
                ? 'Each kill counts as three in the bosstiary.'
                : bossItem
                  ? `Kills count triple: +${bossItem.gain} boss points at ${STEP_LABEL.bosstiary[bossItem.to ?? 1]}.`
                  : boss
                    ? 'Already mastered in your bosstiary.'
                    : 'Each kill counts as three in the bosstiary.'}
            </span>
          </div>
        </div>
      )}
    </section>
  )
}
