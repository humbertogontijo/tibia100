/**
 * A list of monsters as the Cyclopedia groups them (common, rare, bosses), and the pieces every
 * monster row on the map shares: two status icons after the name (bestiary progress and Echo
 * Warden, coloured, named on hover) and the bonus on the right (charm points, or what the tool
 * passes as `aside`). Also the hook the map reads the character's progress through.
 */
import { EntryInfoButton } from '../EntryDetails'
import { useCatalogState } from '../../data/CatalogProvider'
import { useCharacters } from '../../data/characters'
import { mapProgress, type MonsterState, type MapProgress } from '../../lib/mapProgress'
import { monsterEchoPoints } from '@tibia100/shared/completion'
import type { BestiaryEntry } from '../../data/catalog'
import { MonsterArt } from '../LookSprite'
import { CategoryIcon } from '../CategoryIcon'
import { IconEcho } from '../icons'
import type { ReactNode } from 'react'
import { fmt, useT } from '../../i18n'

/** The character's map progress, or null without one (read through here, not passed down: see below). */
export function useProgress(chId: string): MapProgress | null {
  const { catalog } = useCatalogState()
  const character = useCharacters().find((c) => c.id === chId)
  return catalog && character ? mapProgress(catalog, character) : null
}

/** The listed monsters as the Cyclopedia groups them: common, rare (TibiaWiki "Very Rare"), bosses. */
export function MonsterGroups({
  list,
  active,
  onPick,
  chId,
  aside,
}: {
  /** Catalog key and spawn count (0: only TibiaWiki places it there). */
  list: [string, number][]
  active: string
  onPick: (key: string) => void
  /** The character whose progress to mark ('' for none). */
  chId: string
  /** The figure on the right instead of the charm points (or spawn count), and whether the row
   * reads as done (e.g. Echo Wardens: "+15", faded once defeated). */
  aside?: (key: string) => { text: ReactNode; done?: boolean }
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const progress = useProgress(chId)
  if (!catalog) return null
  const groups: { title: string; metric: 'bestiary' | 'bosstiary'; items: [string, number][] }[] = [
    { title: t('map.common'), metric: 'bestiary', items: [] },
    { title: t('map.rare'), metric: 'bestiary', items: [] },
    { title: t('map.bosses'), metric: 'bosstiary', items: [] },
  ]
  for (const item of list) {
    const b = catalog.index.bestiary.get(item[0])
    if (b) groups[b.rare ? 1 : 0]!.items.push(item)
    else if (catalog.index.bosstiary.has(item[0])) groups[2]!.items.push(item)
  }
  return (
    <>
      {groups
        .filter((g) => g.items.length)
        .map((g) => (
          <div key={g.title} className="map-group">
            <h3 className="map-group-title">{g.title}</h3>
            <ul className="map-monsters">
              {g.items.map(([k, n]) => {
                const entry = catalog.index[g.metric].get(k)!
                const st = progress?.of(k)
                const gain = progress?.plan.get(k)?.gain
                const own = aside?.(k)
                return (
                  <li key={k} className="map-row">
                    <button
                      className={`map-monster${(own ? own.done : st?.status === 'done') ? ' done' : ''}`}
                      aria-pressed={k === active}
                      onClick={() => onPick(k)}
                      title={n ? t('map.spawnCount', { n: fmt(n) }) : t('map.wikiOnlyHint')}
                    >
                      <span className="plan-sprite small-sprite">
                        <MonsterArt metric={g.metric} entry={entry} still />
                      </span>
                      <span className="map-monster-name">{entry.name}</span>
                      {progress && <MonsterStatus progress={progress} metric={g.metric} entry={entry} />}
                      {own ? (
                        <span className="small num">{own.text}</span>
                      ) : gain != null && g.metric === 'bestiary' ? (
                        <span className="gain-inline small">+{fmt(gain)}</span>
                      ) : (
                        <span className="muted small">{n ? fmt(n) : t('map.wikiOnly')}</span>
                      )}
                    </button>
                    <EntryInfoButton target={{ metric: g.metric, key: k }} name={entry.name} />
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
    </>
  )
}

/** A monster's progress in words: "Finished", "Step 2 of 4 (312 kills)", "Not started". */
export function stateText(t: ReturnType<typeof useT>, st: MonsterState): string {
  if (st.status === 'done') return t('map.stateDone')
  if (st.status === 'none') return t('map.stateNone')
  const step = t('map.stateStep', { step: st.step, max: st.max })
  return st.kills != null ? `${step} (${t('map.stateKills', { n: fmt(st.kills) })})` : step
}

/**
 * A monster's two status icons: its bestiary (or bosstiary) progress, as that category's client icon
 * (greyed out when not started, with an amber dot when started, a green one when finished), and, for
 * monsters with one, its Echo Warden (green defeated). Each says what it means on hover.
 */
export function MonsterStatus({
  progress,
  metric,
  entry,
}: {
  progress: MapProgress
  metric: 'bestiary' | 'bosstiary'
  entry: { key: string }
}) {
  const t = useT()
  const st = progress.of(entry.key)
  const echo = metric === 'bestiary' && monsterEchoPoints(entry as BestiaryEntry) > 0
  const defeated = echo && (progress.character.echo ?? []).includes(entry.key)
  const book = t(metric === 'bestiary' ? 'map.statusBestiary' : 'map.statusBosstiary', { state: stateText(t, st) })
  const warden = t(defeated ? 'map.statusEchoDone' : 'map.statusEcho')
  return (
    <span className="map-status">
      <span className={`map-status-icon category ${st.status}`}>
        <CategoryIcon category={metric} label={book} />
      </span>
      {echo && (
        <span className={`map-status-icon${defeated ? ' done' : ''}`} title={warden} role="img" aria-label={warden}>
          <IconEcho />
        </span>
      )}
    </span>
  )
}
