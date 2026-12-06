/**
 * Tools: small utilities for playing Tibia. Each tool is a tab at /tools/<id>.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Navigate, useParams } from 'react-router-dom'
import { Sprite } from '../components/ui'
import { useCatalogState } from '../data/CatalogProvider'
import { useCharacters } from '../data/characters'
import { useServerSave } from '../data/serverSave'
import { ALARM_SOUNDS, AlarmScheduler, previewAlarm, type AlarmSettings, type AlarmSound } from '../lib/alarm'
import {
  checkTimes,
  DEFAULT_BOOT,
  detectedBoot,
  formatBootTime,
  lastServerSaveMs,
  parseBootTime,
  schedule,
  serverParts,
  type BootTime,
  type CreatureCheck,
} from '../lib/creatureChecks'
import { assetUrl } from '../lib/paths'
import { creatureSprites } from '../lib/sprites'
import { ObserverHint } from '../observer/ObserverPromo'
import { isEventActive, useObserverLive } from '../observer/useObserver'

const TOOLS = [{ id: 'creature-checker', label: 'Creature checker' }] as const

export function ToolsPage() {
  const { tool } = useParams()
  if (!TOOLS.some((t) => t.id === tool)) return <Navigate to={`/tools/${TOOLS[0].id}`} replace />
  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Tools</h1>
          <p>Little helpers for your hunts.</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Tools">
        {TOOLS.map((t) => (
          <NavLink key={t.id} to={`/tools/${t.id}`} role="tab" aria-selected={tool === t.id}>
            {t.label}
          </NavLink>
        ))}
      </div>
      {tool === 'creature-checker' && <CreatureChecker />}
    </div>
  )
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
  silenced: string[]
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
  silenced: [],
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
  [0, 'At check time'],
  [30, '30 s before'],
  [60, '1 min before'],
  [120, '2 min before'],
] as const

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const shortTimeFmt = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

function countdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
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

function CreatureChecker() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs)
  const update = (patch: Partial<Prefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch }
      savePrefs(next)
      return next
    })
  const now = useNow()

  // ---- boot time: detected from the server-save watcher, or set by hand ----
  const { data: saveData, loading: saveLoading } = useServerSave()
  const characters = useCharacters()
  const myWorlds = useMemo(
    () => [...new Set(characters.map((c) => c.world.trim()).filter(Boolean))].sort(),
    [characters],
  )
  const allWorlds = useMemo(() => Object.keys(saveData?.worlds ?? {}).sort(), [saveData])
  const world = prefs.world || myWorlds.find((w) => allWorlds.includes(w)) || myWorlds[0] || ''
  const detected = detectedBoot(saveData, world, now)
  const auto = prefs.bootMode === 'auto'
  const boot: BootTime = auto ? (detected?.boot ?? DEFAULT_BOOT) : (parseBootTime(prefs.boot) ?? DEFAULT_BOOT)
  const bootText = formatBootTime(boot)
  const setManualBoot = (t: BootTime) => update({ boot: formatBootTime(t), bootMode: 'manual' })
  // Observer (once linked) knows when Bewitched is on; the switch is for everyone else.
  const observerBewitched = isEventActive(useObserverLive().all, 'bewitched')
  const bewitched = prefs.bewitched || observerBewitched
  const events = useMemo(() => new Set(bewitched ? ['bewitched'] : []), [bewitched])
  const plan = schedule(boot, now, { events })
  const silenced = new Set(prefs.silenced)

  // ---- alarm ----
  const scheduler = useRef<AlarmScheduler | null>(null)
  scheduler.current ??= new AlarmScheduler()
  const [alarmOn, setAlarmOn] = useState(false)
  const settings: AlarmSettings = { sound: prefs.sound, volume: prefs.volume, repeats: prefs.repeats }
  // Alarm instants for the next hours, for every creature with sound on.
  const alarmTimes = () => {
    const t = Date.now()
    const p = schedule(boot, t, { events })
    const out: number[] = []
    for (const c of p.checks) {
      if (silenced.has(c.check.id)) continue
      for (const at of checkTimes(p.anchorMs, c.check, t, t + 3 * 3600_000)) out.push(at - prefs.lead * 1000)
    }
    return out
  }
  const alarmKey = `${bootText}|${bewitched}|${prefs.silenced.join(',')}|${prefs.sound}|${prefs.volume}|${prefs.repeats}|${prefs.lead}`
  useEffect(() => {
    if (alarmOn) scheduler.current!.update(alarmTimes, settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmKey, alarmOn])
  useEffect(() => () => scheduler.current?.stop(), [])

  const toggleAlarm = () => {
    if (alarmOn) {
      scheduler.current!.stop()
      setAlarmOn(false)
    } else if (scheduler.current!.start(alarmTimes, settings)) setAlarmOn(true)
  }

  // Countdown in the tab title, so it's visible from other tabs.
  const soonest = plan.checks[0]
  useEffect(() => {
    if (!soonest) return
    const prev = document.title
    document.title = `${countdown(soonest.nextMs - now)} ${soonest.check.name} · Creature checker`
    return () => {
      document.title = prev
    }
  }, [soonest, now])

  const serverNow = serverParts(now)
  const bootLocal = timeFmt.format(plan.anchorMs)
  const setBootNow = () => setManualBoot(serverNow)
  const bootHint = (() => {
    if (!auto) return 'Using the time you set.'
    if (!world) return 'Pick your world to use the boot time detected after server save.'
    if (detected)
      return `${world} came back between ${timeFmt.format(detected.fromMs)} and ${timeFmt.format(detected.toMs)} your time; checks count from the earlier one, so you're never late.`
    const currentCycle = saveData && Date.parse(saveData.serverSaveAt) === lastServerSaveMs(now)
    if (saveLoading) return 'Loading detected boot times…'
    if (currentCycle && saveData.missed) return "Today's server save wasn't recorded; using 10:00. Set the exact time by hand if you know it."
    if (currentCycle && !(world in saveData.worlds)) return `No boot data for ${world}; using 10:00.`
    if (currentCycle) return `Waiting for ${world} to come back online; using 10:00 until then.`
    return 'No boot data for this server save yet (it shows up a few minutes after worlds come back); using 10:00.'
  })()

  return (
    <div className="stack gap-16">
      <div className="checker-controls">
        <section className="card card-pad stack gap-12">
          <h2 className="section-title">Server boot</h2>
          <div className="row gap-8 wrap">
            <label className="field" style={{ flex: '1 1 140px' }}>
              <span className="field-label">World</span>
              <select className="select" value={world} onChange={(e) => update({ world: e.target.value, bootMode: 'auto' })}>
                {!world && <option value="">Choose a world…</option>}
                {myWorlds.length > 0 && (
                  <optgroup label="Your characters">
                    {myWorlds.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="All worlds">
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
              <span className="field-label">Boot time (server time, CET/CEST)</span>
              <input
                className="input num"
                type="time"
                step={1}
                value={bootText}
                onChange={(e) => {
                  const t = e.target.value && parseBootTime(e.target.value)
                  if (t) setManualBoot(t)
                }}
              />
            </label>
          </div>
          <div className="row gap-8 wrap">
            <button type="button" className="btn btn-sm" onClick={setBootNow}>
              Server is up now
            </button>
            {!auto && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => update({ bootMode: 'auto' })}>
                Use detected boot
              </button>
            )}
          </div>
          <p className="field-hint">
            {bootHint} Last boot {bootLocal} your time.
          </p>
          <label className="toggle">
            <input
              type="checkbox"
              checked={bewitched}
              disabled={observerBewitched}
              onChange={(e) => update({ bewitched: e.target.checked })}
            />
            <span>
              Bewitched event is on{' '}
              <span className="muted">{observerBewitched ? '(Observer says so; adds Bane Lord)' : '(adds Bane Lord)'}</span>
            </span>
          </label>
          <ObserverHint id="checker-bewitched">With Observer linked, events like Bewitched switch on by themselves.</ObserverHint>
        </section>

        <section className="card card-pad stack gap-12">
          <div className="checker-alarm-head">
            <h2 className="section-title">Alarm</h2>
            <button
              type="button"
              className={`btn btn-sm ${alarmOn ? 'alarm-live' : 'btn-primary'}`}
              aria-pressed={alarmOn}
              onClick={toggleAlarm}
            >
              {alarmOn ? (
                <>
                  <span className="live-dot" aria-hidden /> Alarm on · Stop
                </>
              ) : (
                'Turn alarm on'
              )}
            </button>
          </div>
          <div className="checker-alarm-grid">
            <label className="field">
              <span className="field-label">Sound</span>
              <select className="select" value={prefs.sound} onChange={(e) => update({ sound: e.target.value as AlarmSound })}>
                {Object.entries(ALARM_SOUNDS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">When</span>
              <select className="select" value={prefs.lead} onChange={(e) => update({ lead: Number(e.target.value) })}>
                {LEAD_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Repeat</span>
              <select className="select" value={prefs.repeats} onChange={(e) => update({ repeats: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? 'Once' : `${n} times`}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label num">Volume {prefs.volume}%</span>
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
              {alarmOn
                ? 'Keep this tab open; alarms play even while it is in the background.'
                : 'Sounds for every creature with the bell on. Turn it on to start.'}
            </p>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => previewAlarm(settings)}>
              Preview
            </button>
          </div>
        </section>
      </div>

      <ul className="checker-grid">
        {plan.checks.map(({ check, nextMs, upcoming }, i) => {
          const soundOn = !silenced.has(check.id)
          return (
            <li key={check.id} className={`card checker-card${i === 0 ? ' soonest' : ''}`}>
              <div className="checker-head">
                <CheckSprite check={check} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="checker-name">{check.name}</div>
                  <div className="muted small">Every {check.intervalMinutes} min</div>
                </div>
                <button
                  type="button"
                  className={`btn btn-icon btn-sm ${soundOn ? '' : 'btn-ghost'}`}
                  aria-pressed={soundOn}
                  aria-label={`${soundOn ? 'Mute' : 'Unmute'} alarm for ${check.name}`}
                  title={soundOn ? 'Alarm on for this creature' : 'Alarm muted for this creature'}
                  onClick={() =>
                    update({
                      silenced: soundOn ? [...prefs.silenced, check.id] : prefs.silenced.filter((x) => x !== check.id),
                    })
                  }
                >
                  {soundOn ? '🔔' : '🔕'}
                </button>
              </div>
              <div className="checker-count num">{countdown(nextMs - now)}</div>
              <div className="muted small">Next at {timeFmt.format(nextMs)}</div>
              {upcoming.length > 1 && (
                <details className="checker-upcoming">
                  <summary>All checks until server save ({upcoming.length - 1} more)</summary>
                  <ul className="num">
                    {upcoming.slice(1).map((t) => (
                      <li key={t}>{shortTimeFmt.format(t)}</li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          )
        })}
      </ul>

      <p className="muted small">
        These creatures can only appear at set intervals after the server boots, so being there at the check time is what
        counts. Times are shown in your timezone; checks are listed until the next server save.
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
  const entry = catalog?.index.bosstiary.get(key) ?? catalog?.index.bestiary.get(key)
  return (
    <span className="checker-sprite">
      <Sprite src={[assetUrl(`sprites/checks/${key}.gif`), ...creatureSprites({ key, name, img: entry?.img })]} alt={name} />
    </span>
  )
}
