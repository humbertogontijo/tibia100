/**
 * Tools: the map and utilities for playing Tibia, each a tab at /tools/<id>, under one character
 * picker (`?ch=<character id>`, remembered per browser) that the character tools follow: the map
 * (its state in the URL too, see `components/map/mapLinks.ts`), the charm planner and the Fragment
 * Workshop (changes save straight away; shared characters are read-only). The boss chances and the
 * creature checker show the picked character's world.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { CharmsPanel } from '../components/CharmsPanel'
import { WorkshopPanel } from '../components/WorkshopPanel'
import { MapExplorer, type MapState } from '../components/map/MapExplorer'
import { mapStateFrom, mapStateParams, rememberMapCharacter, rememberedCharacterChoice } from '../components/map/mapLinks'
import { IconBell, IconBellOff } from '../components/icons'
import { BoostedHistory } from '../components/BoostedHistory'
import { BossChances } from '../components/BossChances'
import { CreatureArt } from '../components/LookSprite'
import { useCatalogState } from '../data/CatalogProvider'
import type { Catalog } from '../data/catalog'
import { saveCharacter, useCharacters, type Character } from '../data/characters'
import { useServerSave } from '../data/serverSave'
import {
  ALARM_SOUNDS,
  AlarmScheduler,
  audioLocked,
  onAudioStateChange,
  previewAlarm,
  unlockAudio,
  type AlarmSettings,
  type AlarmSound,
} from '../lib/alarm'
import {
  checkTimes,
  DEFAULT_BOOT,
  detectedBoot,
  eventRunAt,
  formatBootTime,
  lastServerSaveMs,
  parseBootTime,
  schedule,
  type BootTime,
  type CreatureCheck,
} from '../lib/creatureChecks'
import { ObserverHint } from '../observer/ObserverPromo'
import { isEventActive, useObserverLive } from '../observer/useObserver'
import { locale, useT } from '../i18n'
import { CharacterSelect } from '../components/CharacterSelect'

const TOOLS = [
  { id: 'map', label: 'nav.map' },
  { id: 'charms', label: 'charms.title' },
  { id: 'workshop', label: 'workshop.title' },
  { id: 'bosses', label: 'tools.bosses' },
  { id: 'creature-checker', label: 'tools.checker' },
  { id: 'boosted', label: 'tools.boosted' },
] as const

export function ToolsPage() {
  const { tool } = useParams()
  const t = useT()
  const [params, setParams] = useSearchParams()
  const characters = useCharacters()
  // The character: the link's, else the last pick (none included), else the first of your own.
  const wanted = params.get('ch') ?? rememberedCharacterChoice()
  const character =
    wanted === null ? (characters.find((c) => c.source.kind !== 'shared') ?? null) : (characters.find((c) => c.id === wanted) ?? null)
  const pickCharacter = (id: string) => {
    rememberMapCharacter(id)
    const next = new URLSearchParams(params)
    if (id) next.set('ch', id)
    else next.delete('ch')
    setParams(next, { replace: true })
  }
  if (!TOOLS.some((x) => x.id === tool)) return <Navigate to={`/tools/${TOOLS[0].id}${character ? `?ch=${character.id}` : ''}`} replace />
  return (
    <div>
      <div className="page-head tools-head">
        <div>
          <h1>{t('nav.tools')}</h1>
          <p>{t('tools.sub')}</p>
        </div>
        {characters.length > 0 && (
          <label className="field tools-character">
            <span className="field-label">{t('map.character')}</span>
            <CharacterSelect characters={characters} value={character?.id ?? ''} onChange={pickCharacter} />
          </label>
        )}
      </div>
      <div className="tabs" role="tablist" aria-label={t('nav.tools')}>
        {TOOLS.map((x) => (
          <NavLink key={x.id} to={`/tools/${x.id}${character ? `?ch=${character.id}` : ''}`} role="tab" aria-selected={tool === x.id}>
            {t(x.label)}
          </NavLink>
        ))}
      </div>
      {tool === 'map' && <MapTool character={character} />}
      {(tool === 'charms' || tool === 'workshop') && <BuildTool tool={tool} character={character} />}
      {tool === 'creature-checker' && <CreatureChecker character={character} />}
      {tool === 'boosted' && <WithCatalog>{(catalog) => <BoostedHistory catalog={catalog} />}</WithCatalog>}
      {tool === 'bosses' && <WithCatalog>{(catalog) => <BossChances catalog={catalog} character={character} />}</WithCatalog>}
    </div>
  )
}

/** The map, its state in the URL; the page's picker chooses the character. */
function MapTool({ character }: { character: Character | null }) {
  const [params, setParams] = useSearchParams()
  const state: MapState = { ...mapStateFrom(params), ch: character?.id ?? '' }
  const onChange = (next: Partial<MapState>) => setParams(mapStateParams({ ...state, ...next }), { replace: true })
  return <MapExplorer state={state} onChange={onChange} characterPicker={false} />
}

/** The charm planner or the Fragment Workshop for the picked character. */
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
      {!editable && <div className="banner" style={{ marginBottom: 16 }}>{t('char.readOnly')}</div>}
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

type Prefs = {
  /** Manual boot time (server time), used when `bootMode` is 'manual'. */
  boot: string
  /** 'auto': the boot the server-save watcher saw for `world` (10:00 until it has one). */
  bootMode: 'auto' | 'manual'
  /** World whose detected boot to use ('' = first character's world). */
  world: string
  bewitched: boolean
  /** Creatures with the alarm on (off by default). */
  alarms: string[]
  sound: AlarmSound
  volume: number
  repeats: number
  /** Seconds before the check to sound the alarm. */
  lead: number
}

const PREFS_KEY = 'ttf.creatureChecker.v1'
const DEFAULT_PREFS: Prefs = {
  boot: formatBootTime(DEFAULT_BOOT),
  bootMode: 'auto',
  world: '',
  bewitched: false,
  alarms: [],
  sound: 'pulse',
  volume: 70,
  repeats: 1,
  lead: 0,
}

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<Prefs>) }
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_PREFS
}

function savePrefs(p: Prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable */
  }
}

const LEAD_OPTIONS = [
  [0, 'tools.lead0'],
  [30, 'tools.lead30'],
  [60, 'tools.lead60'],
  [120, 'tools.lead120'],
] as const

const timeFmt = {
  format: (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
}
const shortTimeFmt = {
  format: (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }),
}

function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/**
 * Whether the browser is holding audio back (no click on the page yet). While `active`, the
 * first click or key press anywhere unlocks it.
 */
function useAudioLocked(active: boolean): boolean {
  const [locked, setLocked] = useState(() => active && audioLocked())
  useEffect(() => {
    if (!active) return
    const sync = () => setLocked(audioLocked())
    sync()
    const off = onAudioStateChange(sync)
    const unlock = () => unlockAudio()
    document.addEventListener('pointerdown', unlock)
    document.addEventListener('keydown', unlock)
    return () => {
      off()
      document.removeEventListener('pointerdown', unlock)
      document.removeEventListener('keydown', unlock)
    }
  }, [active])
  return active && locked
}

function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const id = window.setInterval(tick, stepMs)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [stepMs])
  return now
}

/** `character`: the one picked above; its world is the one checked (else the world select). */
function CreatureChecker({ character }: { character: Character | null }) {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const update = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch }
      savePrefs(next)
      return next
    })
  const now = useNow()
  const t = useT()

  // ---- boot time: detected from the server-save watcher, or set by hand ----
  const { data: saveData, loading: saveLoading } = useServerSave()
  const characters = useCharacters()
  const myWorlds = useMemo(
    () => [...new Set(characters.map((c) => c.world.trim()).filter(Boolean))].sort(),
    [characters],
  )
  const allWorlds = useMemo(() => Object.keys(saveData?.worlds ?? {}).sort(), [saveData])
  const charWorld = character?.world.trim() ?? ''
  const world = charWorld || prefs.world || myWorlds.find((w) => allWorlds.includes(w)) || myWorlds[0] || ''
  const detected = detectedBoot(saveData, world, now)
  const auto = prefs.bootMode === 'auto'
  const boot: BootTime = auto ? (detected?.boot ?? DEFAULT_BOOT) : (parseBootTime(prefs.boot) ?? DEFAULT_BOOT)
  const bootText = formatBootTime(boot)
  const setManualBoot = (b: BootTime) => update({ boot: formatBootTime(b), bootMode: 'manual' })
  // Bewitched turns on by itself in its yearly window (the catalog's TibiaWiki dates) or when
  // Observer (once linked) reports it; the switch covers CipSoft moving it.
  const { catalog } = useCatalogState()
  const observerBewitched = isEventActive(useObserverLive().all, 'bewitched')
  const bewitchedRun = eventRunAt(catalog?.event?.find((e) => e.key === 'bewitched')?.windows ?? [], now)
  const seasonBewitched = bewitchedRun !== null
  const autoBewitched = observerBewitched || seasonBewitched
  const bewitched = prefs.bewitched || autoBewitched
  const events = useMemo(() => new Set(bewitched ? ['bewitched'] : []), [bewitched])
  const plan = schedule(boot, now, { events })
  const alarms = new Set(prefs.alarms)

  // ---- alarm: on while any listed creature has its bell on ----
  const scheduler = useRef<AlarmScheduler | null>(null)
  scheduler.current ??= new AlarmScheduler()
  const alarmCount = plan.checks.filter((c) => alarms.has(c.check.id)).length
  const alarmOn = alarmCount > 0
  const locked = useAudioLocked(alarmOn)
  const settings: AlarmSettings = { sound: prefs.sound, volume: prefs.volume, repeats: prefs.repeats }
  // Alarm instants for the next hours, for every creature with sound on.
  const alarmTimes = () => {
    const ms = Date.now()
    const p = schedule(boot, ms, { events })
    const out: number[] = []
    for (const c of p.checks) {
      if (!alarms.has(c.check.id)) continue
      for (const at of checkTimes(p.anchorMs, c.check, ms, ms + 3 * 3600_000)) out.push(at - prefs.lead * 1000)
    }
    return out
  }
  const alarmKey = `${bootText}|${bewitched}|${prefs.alarms.join(',')}|${prefs.sound}|${prefs.volume}|${prefs.repeats}|${prefs.lead}`
  useEffect(() => {
    if (alarmOn) scheduler.current!.start(alarmTimes, settings)
    else scheduler.current!.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmKey, alarmOn])
  useEffect(() => () => scheduler.current?.stop(), [])

  const toggleCreatureAlarm = (id: string) => {
    unlockAudio() // a click: lets the browser start audio
    update({ alarms: alarms.has(id) ? prefs.alarms.filter((x) => x !== id) : [...prefs.alarms, id] })
  }

  const bootLocal = timeFmt.format(plan.anchorMs)
  const bootHint = (() => {
    if (!auto) return t('tools.usingSet')
    if (!world) return t('tools.pickWorld')
    if (detected) return t('tools.firstSeen', { world, time: timeFmt.format(detected.toMs) })
    const currentCycle = saveData && Date.parse(saveData.serverSaveAt) === lastServerSaveMs(now)
    if (saveLoading) return t('tools.loadingBoot')
    if (currentCycle && !(world in saveData.worlds)) return t('tools.noBootWorld', { world })
    if (currentCycle) return t('tools.waiting', { world })
    return t('tools.noBoot')
  })()

  return (
    <div className="stack gap-16">
      <div className="checker-controls">
        <section className="card card-pad stack gap-12">
          <h2 className="section-title">{t('tools.serverBoot')}</h2>
          <div className="row gap-8 wrap" style={{ alignItems: 'flex-end' }}>
            <label className="field" style={{ flex: '1 1 140px' }}>
              <span className="field-label">{t('char.world')}</span>
              <select
                className="select"
                value={world}
                disabled={!!charWorld}
                onChange={(e) => update({ world: e.target.value, bootMode: 'auto' })}
              >
                {!world && <option value="">{t('tools.chooseWorld')}</option>}
                {myWorlds.length > 0 && (
                  <optgroup label={t('tools.yourChars')}>
                    {myWorlds.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={t('tools.allWorlds')}>
                  {allWorlds
                    .filter((w) => !myWorlds.includes(w))
                    .map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  {world && !myWorlds.includes(world) && !allWorlds.includes(world) && <option value={world}>{world}</option>}
                </optgroup>
              </select>
            </label>
            <label className="field" style={{ flex: '1 1 140px' }}>
              <span className="field-label">{t('tools.bootTime')}</span>
              <input
                className="input num"
                type="time"
                step={1}
                value={bootText}
                onChange={(e) => {
                  const b = e.target.value && parseBootTime(e.target.value)
                  if (b) setManualBoot(b)
                }}
              />
            </label>
          </div>
          {!auto && (
            <div className="row gap-8 wrap">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => update({ bootMode: 'auto' })}>
                {t('tools.useDetected')}
              </button>
            </div>
          )}
          <p className="field-hint">
            {bootHint}
            {!(auto && detected) && ` ${t('tools.lastBoot', { time: bootLocal })}`}
          </p>
          <label className="toggle">
            <input
              type="checkbox"
              checked={bewitched}
              disabled={autoBewitched}
              onChange={(e) => update({ bewitched: e.target.checked })}
            />
            <span>
              {t('tools.bewitched')}{' '}
              <span className="muted">
                {observerBewitched
                  ? t('tools.bewObserver')
                  : bewitchedRun
                    ? t('tools.bewSeason', {
                        end: new Intl.DateTimeFormat(locale(), { month: 'long', day: 'numeric' }).format(bewitchedRun.endMs),
                      })
                    : t('tools.bewAdds')}
              </span>
            </span>
          </label>
          <ObserverHint id="checker-bewitched">{t('tools.bewHint')}</ObserverHint>
        </section>

        <section className="card card-pad stack gap-12">
          <div className="checker-alarm-head">
            <h2 className="section-title">{t('tools.alarm')}</h2>
            {/* Fixed height (a small button's) so nothing shifts when the button comes and goes. */}
            <div className="row gap-8 alarm-head-status">
              <span className={`alarm-status ${alarmOn ? 'alarm-live' : 'muted'}`} role="status">
                {alarmOn ? (
                  <>
                    <span className="live-dot" aria-hidden /> {t('tools.onFor', { n: alarmCount })}
                  </>
                ) : (
                  t('tools.off')
                )}
              </span>
              {alarmOn && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => update({ alarms: [] })}>
                  {t('tools.allOff')}
                </button>
              )}
            </div>
          </div>
          <div className="checker-alarm-grid">
            <label className="field">
              <span className="field-label">{t('tools.sound')}</span>
              <select className="select" value={prefs.sound} onChange={(e) => update({ sound: e.target.value as AlarmSound })}>
                {Object.entries(ALARM_SOUNDS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">{t('tools.when')}</span>
              <select className="select" value={prefs.lead} onChange={(e) => update({ lead: Number(e.target.value) })}>
                {LEAD_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {t(l)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">{t('tools.repeat')}</span>
              <select className="select" value={prefs.repeats} onChange={(e) => update({ repeats: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? t('tools.once') : t('tools.times', { n })}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label num">{t('tools.volume', { n: prefs.volume })}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={prefs.volume}
                onChange={(e) => update({ volume: Number(e.target.value) })}
                style={{ accentColor: 'var(--accent)' }}
              />
            </label>
          </div>
          <div className="checker-alarm-foot">
            <p className="field-hint">
              {!alarmOn
                ? t('tools.hintOff')
                : locked
                  ? t('tools.hintLocked')
                  : t('tools.hintOn')}
            </p>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => previewAlarm(settings)}>
              {t('tools.preview')}
            </button>
          </div>
        </section>
      </div>

      <ul className="checker-grid">
        {/* The ones with the bell on first (what you're waiting on), then the soonest. */}
        {[...plan.checks]
          .sort((a, b) => Number(alarms.has(b.check.id)) - Number(alarms.has(a.check.id)) || a.nextMs - b.nextMs)
          .map(({ check, nextMs, upcoming }) => {
          const soundOn = alarms.has(check.id)
          return (
            <li key={check.id} className={`card checker-card${soundOn ? ' alarmed' : ''}`}>
              <div className="checker-head">
                <CheckSprite check={check} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="checker-name">{check.name}</div>
                  <div className="muted small">{t('tools.every', { n: check.intervalMinutes })}</div>
                </div>
                <button
                  type="button"
                  className={`btn btn-icon btn-sm bell-btn${soundOn ? ' bell-on' : ''}`}
                  aria-pressed={soundOn}
                  aria-label={t('tools.alarmFor', { name: check.name })}
                  title={soundOn ? t('tools.bellOff') : t('tools.bellOn')}
                  onClick={() => toggleCreatureAlarm(check.id)}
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
        })}
      </ul>

      <p className="muted small">
        {t('tools.footer')}
      </p>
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
