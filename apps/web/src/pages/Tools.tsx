/**
 * Tools: the map and utilities for playing Tibia, each a tab at /tools/<id>. The character tools
 * follow the character selected in the account menu (old `?ch=<id>` links select it): the map
 * (its state in the URL too, see `components/map/mapLinks.ts`), the charm planner and the Fragment
 * Workshop (changes save straight away; shared characters are read-only). The spawn chances and the
 * monster checker follow the selected character's world (the checker's settings are site-wide, see
 * `data/monsterChecker`). Events moved to the Today page.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { CharmsPanel } from '../components/CharmsPanel'
import { WorkshopPanel } from '../components/WorkshopPanel'
import { MapExplorer, type MapState } from '../components/map/MapExplorer'
import { mapStateFrom, mapStateParams } from '../components/map/mapLinks'
import { IconBell, IconBellOff } from '../components/icons'
import { SpawnChances } from '../components/SpawnChances'
import { openRowProps, useOpenEntry, type EntryTarget } from '../components/EntryDetails'
import { MonsterArt } from '../components/LookSprite'
import { countdown, orderChecks, ServerBootSettings, shortTimeFmt, timeFmt } from '../components/MonsterCheckerControls'
import { KindActions, KindStatus } from '../components/KindStatus'
import { useCatalogState } from '../data/CatalogProvider'
import { useMonsterChecker } from '../data/monsterChecker'
import type { Catalog } from '../data/catalog'
import { saveCharacter, useActiveCharacter, type Character } from '../data/characters'
import { useStoredChoice } from '../data/prefs'
import type { MonsterCheck } from '../lib/monsterChecks'
import { useT } from '../i18n'

const TOOLS = [
  { id: 'map', label: 'nav.map' },
  { id: 'charms', label: 'charms.title' },
  { id: 'workshop', label: 'workshop.title' },
  { id: 'spawn-chances', label: 'tools.spawnChances' },
  { id: 'creature-checker', label: 'tools.checker' },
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
  // Events lives on the Today page now.
  if (tool === 'events') return <Navigate to="/today" replace />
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
      {tool === 'creature-checker' && <MonsterChecker />}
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

// ---- monster checker ---------------------------------------------------------------------

/**
 * The monster checker. Its world follows the active character (see `data/monsterChecker`). A card
 * opens its monster's details, with its spawn chance there.
 */
function MonsterChecker() {
  const c = useMonsterChecker()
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
            <KindActions kind="creature" count={c.alarmCount} onClear={c.allAlarmsOff} />
          </div>
          <KindStatus kind="creature" count={c.alarmCount} paused={c.paused} />
          <p className="field-hint m-0">
            {c.paused ? t('notif.monsterPaused') : !c.alarmOn ? t('tools.hintOff') : c.locked ? t('tools.hintLocked') : t('tools.hintOn')}
          </p>
          <p className="field-hint m-0">
            {t('tools.soundMoved')} <Link to="/account#notifications">{t('alarms.settings')}</Link>
          </p>
        </section>
      </div>

      <ul className="checker-grid">
        {orderChecks(c.plan.checks, c.alarms).map(({ check, nextMs, upcoming }) => (
          <CheckCard
            key={check.id}
            check={check}
            nextMs={nextMs}
            upcoming={upcoming}
            now={c.now}
            soundOn={c.alarms.has(check.id)}
            onToggleAlarm={() => c.toggleAlarm(check.id)}
          />
        ))}
      </ul>

      <p className="muted small">{t('tools.footer')}</p>
    </div>
  )
}

/** How long each creature of a check of several (the Hive's) shows on its card. */
const ROTATE_MS = 3000

/**
 * A check's card. A check of several creatures shows each in turn, its name and look, and stops on
 * the one shown while the pointer or focus is on the card; a click opens that creature's details
 * (or what the check `opens`, for a creature in neither cyclopedia list).
 */
function CheckCard({
  check,
  nextMs,
  upcoming,
  now,
  soundOn,
  onToggleAlarm,
}: {
  check: MonsterCheck
  nextMs: number
  upcoming: number[]
  now: number
  soundOn: boolean
  onToggleAlarm: () => void
}) {
  const t = useT()
  const { catalog } = useCatalogState()
  const openEntry = useOpenEntry()
  const names = check.sprites ?? [check.name]
  const [i, setI] = useState(0)
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (names.length < 2 || held) return
    const id = window.setInterval(() => setI((n) => (n + 1) % names.length), ROTATE_MS)
    return () => window.clearInterval(id)
  }, [names.length, held])
  const name = names[i % names.length]!
  const key = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  const boss = catalog?.index.bosstiary.get(key)
  const monster = catalog?.index.bestiary.get(key)
  const target: EntryTarget | null = boss ? { metric: 'bosstiary', key } : monster ? { metric: 'bestiary', key } : (check.opens ?? null)
  return (
    <li
      className={`card checker-card${soundOn ? ' alarmed' : ''}`}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
      {...openRowProps(openEntry && target ? () => openEntry(target) : null)}
    >
      <div className="checker-head">
        <span className="checker-sprite">
          <MonsterArt metric={boss ? 'bosstiary' : 'bestiary'} entry={boss ?? monster ?? { key, name }} />
        </span>
        <div className="grow min-0">
          <div className="checker-name">{name}</div>
          <div className="muted small">{t('tools.every', { n: check.intervalMinutes })}</div>
        </div>
        <button
          type="button"
          className={`btn btn-icon btn-sm bell-btn${soundOn ? ' bell-on' : ''}`}
          aria-pressed={soundOn}
          aria-label={t('tools.alarmFor', { name: check.name })}
          title={soundOn ? t('tools.bellOff') : t('tools.bellOn')}
          onClick={onToggleAlarm}
        >
          {soundOn ? <IconBell /> : <IconBellOff />}
        </button>
      </div>
      <div className="checker-count num">{countdown(nextMs - now)}</div>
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
}
