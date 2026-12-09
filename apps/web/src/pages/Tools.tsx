/**
 * Tools: the map and utilities for playing Tibia, each a tab at /tools/<id>. The character tools
 * follow the character selected in the account menu (old `?ch=<id>` links select it): the map
 * (its state in the URL too, see `components/map/mapLinks.ts`), the charm planner and the Fragment
 * Workshop (changes save straight away; shared characters are read-only). The spawn chances and the
 * creature checker follow the selected character's world (the checker's settings are site-wide, see
 * `data/creatureChecker`). Events lists what's on and coming, with what the character is missing.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { CharmsPanel } from '../components/CharmsPanel'
import { WorkshopPanel } from '../components/WorkshopPanel'
import { MapExplorer, type MapState } from '../components/map/MapExplorer'
import { mapStateFrom, mapStateParams } from '../components/map/mapLinks'
import { IconBell, IconBellOff } from '../components/icons'
import { SpawnChances } from '../components/SpawnChances'
import { EventCalendar } from '../components/EventCalendar'
import { EntryDetailsProvider } from '../components/EntryDetails'
import { CreatureArt } from '../components/LookSprite'
import { AlarmSoundSettings, AlarmStatus, countdown, orderChecks, RaidAlarmSettings, ServerBootSettings, shortTimeFmt, timeFmt } from '../components/CreatureCheckerControls'
import { useCatalogState } from '../data/CatalogProvider'
import { useCreatureChecker } from '../data/creatureChecker'
import type { Catalog } from '../data/catalog'
import { saveCharacter, useActiveCharacter, type Character } from '../data/characters'
import { useStoredChoice } from '../data/prefs'
import type { CreatureCheck } from '../lib/creatureChecks'
import { useT } from '../i18n'

const TOOLS = [
  { id: 'map', label: 'nav.map' },
  { id: 'charms', label: 'charms.title' },
  { id: 'workshop', label: 'workshop.title' },
  { id: 'spawn-chances', label: 'tools.spawnChances' },
  { id: 'creature-checker', label: 'tools.checker' },
  { id: 'events', label: 'events.title' },
] as const

type ToolId = (typeof TOOLS)[number]['id']
const TOOL_IDS: readonly ToolId[] = TOOLS.map((x) => x.id)

export function ToolsPage() {
  const { tool } = useParams()
  const t = useT()
  const { search } = useLocation()
  const [lastTool, setLastTool] = useStoredChoice<ToolId>('tibia100.tools.tab', TOOL_IDS, TOOLS[0].id)
  const validTool = TOOLS.find((x) => x.id === tool)?.id
  useEffect(() => {
    if (validTool && validTool !== lastTool) setLastTool(validTool)
  }, [validTool, lastTool, setLastTool])
  const character = useActiveCharacter()
  if (!tool) return <Navigate to={`/tools/${lastTool}${search}`} replace />
  if (!validTool) return <Navigate to="/" replace />
  return (
    <div>
      <div className="page-head tools-head">
        <div>
          <h1>{t('nav.tools')}</h1>
          <p>{t('tools.sub')}</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label={t('nav.tools')}>
        {TOOLS.map((x) => (
          <NavLink key={x.id} to={`/tools/${x.id}`} role="tab" aria-selected={tool === x.id}>
            {t(x.label)}
          </NavLink>
        ))}
      </div>
      {tool === 'map' && <MapTool />}
      {(tool === 'charms' || tool === 'workshop') && <BuildTool tool={tool} character={character} />}
      {tool === 'creature-checker' && <CreatureChecker />}
      {tool === 'events' && (
        <WithCatalog>
          {(catalog) => (
            <EntryDetailsProvider catalog={catalog} character={character ?? undefined}>
              <EventCalendar catalog={catalog} character={character} />
            </EntryDetailsProvider>
          )}
        </WithCatalog>
      )}
      {tool === 'spawn-chances' && <WithCatalog>{(catalog) => <SpawnChances catalog={catalog} character={character} />}</WithCatalog>}
    </div>
  )
}

/** The map, its state in the URL; it shows the selected character. */
function MapTool() {
  const [params, setParams] = useSearchParams()
  const state: MapState = mapStateFrom(params)
  const onChange = (next: Partial<MapState>) => setParams(mapStateParams({ ...state, ...next }), { replace: true })
  return <MapExplorer state={state} onChange={onChange} />
}

/** The charm planner or the Fragment Workshop for the selected character. */
function BuildTool({ tool, character }: { tool: 'charms' | 'workshop'; character: Character | null }) {
  const { catalog } = useCatalogState()
  const t = useT()
  if (!character)
    return (
      <p className="card card-pad muted">
        {t('tools.needCharacter')} <Link to="/add">{t('tools.addCharacter')}</Link>
      </p>
    )
  if (!catalog) return <p className="muted">{t('common.loading')}</p>
  const editable = character.source.kind !== 'shared'
  const onChange = editable ? (next: Character) => saveCharacter(next) : undefined
  return (
    <>
      {!editable && <div className="banner mb-16">{t('char.readOnly')}</div>}
      {tool === 'charms' ? (
        <CharmsPanel catalog={catalog} character={character} editable={editable} onChange={onChange} />
      ) : (
        <WorkshopPanel catalog={catalog} character={character} editable={editable} onChange={onChange} />
      )}
    </>
  )
}

/** A tab that needs the catalog: "loading" until it's in. */
function WithCatalog({ children }: { children: (catalog: Catalog) => ReactNode }) {
  const { catalog } = useCatalogState()
  const t = useT()
  return catalog ? children(catalog) : <p className="muted">{t('common.loading')}</p>
}

// ---- creature checker ---------------------------------------------------------------------

/**
 * The creature checker. Its world follows the active character (see `data/creatureChecker`).
 */
function CreatureChecker() {
  const c = useCreatureChecker()
  const t = useT()

  return (
    <div className="stack gap-16">
      <div className="checker-controls">
        <section className="card card-pad stack gap-12">
          <h2 className="section-title">{t('tools.serverBoot')}</h2>
          <ServerBootSettings />
        </section>

        <section className="card card-pad stack gap-12">
          <div className="checker-alarm-head">
            <h2 className="section-title">{t('tools.alarm')}</h2>
            <AlarmStatus />
          </div>
          <AlarmSoundSettings />
        </section>
      </div>

      <section className="card card-pad stack gap-12">
        <div className="checker-alarm-head">
          <h2 className="section-title">{t('tools.raidAlarm', { world: c.world || '…' })}</h2>
          <span className={`alarm-status ${c.raidAlarmOn ? 'alarm-live' : 'muted'}`} role="status">
            {c.raidAlarmOn ? (
              <>
                <span className="live-dot" aria-hidden /> {t('tools.raidOn')}
              </>
            ) : (
              t('tools.off')
            )}
          </span>
        </div>
        <RaidAlarmSettings />
      </section>

      <ul className="checker-grid">
        {orderChecks(c.plan.checks, c.alarms).map(({ check, nextMs, upcoming }) => {
          const soundOn = c.alarms.has(check.id)
          return (
            <li key={check.id} className={`card checker-card${soundOn ? ' alarmed' : ''}`}>
              <div className="checker-head">
                <CheckSprite check={check} />
                <div className="grow min-0">
                  <div className="checker-name">{check.name}</div>
                  <div className="muted small">{t('tools.every', { n: check.intervalMinutes })}</div>
                </div>
                <button
                  type="button"
                  className={`btn btn-icon btn-sm bell-btn${soundOn ? ' bell-on' : ''}`}
                  aria-pressed={soundOn}
                  aria-label={t('tools.alarmFor', { name: check.name })}
                  title={soundOn ? t('tools.bellOff') : t('tools.bellOn')}
                  onClick={() => c.toggleAlarm(check.id)}
                >
                  {soundOn ? <IconBell /> : <IconBellOff />}
                </button>
              </div>
              <div className="checker-count num">{countdown(nextMs - c.now)}</div>
              <div className="muted small">{t('tools.nextAt', { time: timeFmt.format(nextMs) })}</div>
              {upcoming.length > 1 && (
                <details className="checker-upcoming">
                  <summary>{t('tools.allChecks', { n: upcoming.length - 1 })}</summary>
                  <ul className="num">
                    {upcoming.slice(1).map((ms) => (
                      <li key={ms}>{shortTimeFmt.format(ms)}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>

      <p className="muted small">{t('tools.footer')}</p>
    </div>
  )
}
function CheckSprite({ check }: { check: CreatureCheck }) {
  const { catalog } = useCatalogState()
  const names = check.sprites ?? [check.name]
  const [i, setI] = useState(0)
  useEffect(() => {
    if (names.length < 2) return
    const id = window.setInterval(() => setI((n) => (n + 1) % names.length), 1500)
    return () => window.clearInterval(id)
  }, [names.length])
  const name = names[i % names.length]!
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const boss = catalog?.index.bosstiary.get(key)
  const creature = catalog?.index.bestiary.get(key)
  const entry = boss ?? creature ?? { key, name }
  return (
    <span className="checker-sprite">
      <CreatureArt metric={boss ? 'bosstiary' : 'bestiary'} entry={entry} />
    </span>
  )
}
