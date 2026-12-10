/**
 * Details for one NPC, by name, as the catalog entries have theirs (`EntryDetails`): its look,
 * where the map has it (the subareas and floors; the travelling traders' towns, Rashid's for each
 * weekday and whether Yasir is visiting the character's world), "Show on map" and its TibiaWiki page
 * (trades and dialogue, which the site doesn't keep). `NpcDetailsProvider` (in the layout) holds the
 * dialog and `useOpenNpc()` opens it.
 */
import { createContext, useContext, useState, type ReactNode } from 'react'
import { areaNameOf, subareaById, useAreas } from '../data/areas'
import { orientalTrader, serverWeekday, yasirSpots } from '../data/mapNpcs'
import { useObserverLive } from '../observer/useObserver'
import { MapLink } from './map/MapDialog'
import { NpcLook } from './map/npcText'
import { IconExternal, IconInfo } from './icons'
import { Dialog } from './ui'
import { fmtDate, useT } from '../i18n'

const OpenNpc = createContext<((name: string) => void) | null>(null)

/** Opens an NPC's details; null outside an `NpcDetailsProvider`. */
export const useOpenNpc = () => useContext(OpenNpc)

/** `world`: the active character's, for whether Yasir is visiting it. */
export function NpcDetailsProvider({ world, children }: { world: string; children: ReactNode }) {
  const [name, setName] = useState<string | null>(null)
  return (
    <OpenNpc.Provider value={setName}>
      {children}
      {name && <NpcDetailsDialog name={name} world={world} onClose={() => setName(null)} />}
    </OpenNpc.Provider>
  )
}

/** A small "details" button beside an NPC's row (whose own click picks it on the map). */
export function NpcInfoButton({ name }: { name: string }) {
  const open = useOpenNpc()
  const t = useT()
  if (!open) return null
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon btn-sm row-info"
      aria-label={t('details.openFor', { name })}
      title={t('details.open')}
      onClick={() => open(name)}
    >
      <IconInfo />
    </button>
  )
}

/**
 * Where Yasir is on `world` today: the towns (one when the announcement names it), none when he
 * isn't visiting, or null when that isn't known (no world, or Observer not linked).
 */
export function useYasirToday(world: string) {
  const areas = useAreas()
  const { linked, all } = useObserverLive()
  const yasir = areas?.travelers.find((x) => x.name === 'Yasir')
  const visits = world ? orientalTrader(all, world) : []
  if (!yasir) return null
  if (visits.length) return yasirSpots(yasir, visits.map((v) => v.text))
  return linked && world ? [] : null
}

/** What to say about Yasir on `world`, from `useYasirToday`. */
export function yasirText(t: ReturnType<typeof useT>, at: ReturnType<typeof useYasirToday>, world: string): string {
  if (at == null) return t('map.tradersYasirHint')
  if (!at.length) return t('map.yasirAway', { world })
  return at.length === 1 ? t('map.yasirToday', { town: at[0]!.town, world }) : t('map.yasirTodayMaybe', { world })
}

// 2023-01-01 was a Sunday: weekday `d` (0 Sunday) is that day plus `d`.
const weekdayName = (d: number) => fmtDate(Date.UTC(2023, 0, 1 + d), { weekday: 'long', timeZone: 'UTC' })
const wikiUrl = (name: string) => `https://tibia.fandom.com/wiki/${encodeURIComponent(name.replace(/ /g, '_'))}`

function NpcDetailsDialog({ name, world, onClose }: { name: string; world: string; onClose: () => void }) {
  const t = useT()
  const areas = useAreas()
  const yasirAt = useYasirToday(world)
  const traveler = areas?.travelers.find((x) => x.name === name)
  const spots = areas ? areas.npcs.filter((n) => n[0] === name) : []
  const look = traveler?.look ?? spots.find((s) => s[5])?.[5]
  const today = serverWeekday()
  const rashid = traveler?.name === 'Rashid' ? traveler : null
  const yasir = traveler?.name === 'Yasir' ? traveler : null
  // The map shows the static NPCs, Rashid where he is today, and Yasir while he visits.
  const onMap = spots.length > 0 || (rashid != null && rashid.spots.some((s) => s.day === today)) || (yasir != null && !!yasirAt?.length)

  // The static spots, one line per subarea and floor.
  const places = [
    ...new Map(
      spots.map(([, , , z, sub]) => {
        const s = sub ? subareaById(areas!, sub) : undefined
        const where = s ? [s.name, areaNameOf(areas!, s.area)].filter(Boolean).join(' · ') : t('npc.noSubarea')
        return [`${sub}:${z}`, `${where} · ${t('map.floorShort', { z })}`] as const
      }),
    ).values(),
  ]

  return (
    <Dialog open onClose={onClose} title={name} subtitle={traveler ? t('map.rashidEyebrow') : t('npc.kind')}>
      <div className="details-head">
        <div className="details-art">{look && <NpcLook look={look} name={name} />}</div>
        <div className="grow min-0 stack gap-8">
          {rashid && (
            <p className="m-0">{t('map.rashidToday', { town: rashid.spots.find((s) => s.day === today)?.town ?? '?' })}</p>
          )}
          {yasir && <p className="m-0">{yasirText(t, yasirAt, world)}</p>}
          {!traveler && !spots.length && <p className="muted small m-0">{t('npc.notOnMap')}</p>}
          <div className="row gap-8 wrap">
            {onMap && <MapLink to={{ n: name }} />}
            <a className="btn btn-sm" href={wikiUrl(name)} target="_blank" rel="noreferrer" title={t('npc.wikiHint')}>
              <IconExternal />
              TibiaWiki
            </a>
          </div>
        </div>
      </div>

      {places.length > 0 && (
        <section>
          <h3 className="details-h">{t('npc.where')}</h3>
          <ul className="npc-places">
            {places.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      {rashid && (
        <section>
          <h3 className="details-h">{t('npc.week')}</h3>
          <table className="boost-table spawn-forecast">
            <tbody>
              {[1, 2, 3, 4, 5, 6, 0].map((d) => {
                const s = rashid.spots.find((x) => x.day === d)
                return (
                  <tr key={d} className={d === today ? 'is-today' : undefined}>
                    <td className="capitalize">
                      {weekdayName(d)}
                      {d === today && <> <span className="tag">{t('npc.today')}</span></>}
                    </td>
                    <td>{s?.town ?? '?'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <p className="muted small">{t('npc.weekHint')}</p>
        </section>
      )}

      {yasir && (
        <section>
          <h3 className="details-h">{t('npc.yasirTowns')}</h3>
          <ul className="npc-places">
            {yasir.spots.map((s) => (
              <li key={s.town}>{s.town}</li>
            ))}
          </ul>
          <p className="muted small">{t('npc.yasirHint')}</p>
        </section>
      )}
    </Dialog>
  )
}
