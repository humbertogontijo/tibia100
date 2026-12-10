/**
 * The creature checker's settings and alarms, for the whole site. The top bar's alarm menu and the
 * Tools page both read them. The scheduler lives here, above the router, so the alarms keep
 * sounding while you browse other pages (and in background tabs, as before).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useCatalogState } from './CatalogProvider'
import { useActiveCharacter, useCharacters } from './characters'
import { useServerSave } from './serverSave'
import { AlarmScheduler, audioLocked, onAudioStateChange, previewAlarm, unlockAudio, type AlarmSettings, type AlarmSound } from '../lib/alarm'
import {
  checkTimes,
  DEFAULT_BOOT,
  detectedBoot,
  eventRunAt,
  formatBootTime,
  parseBootTime,
  pickWorld,
  schedule,
  type BootTime,
  type DetectedBoot,
  type ServerSaveData,
} from '../lib/creatureChecks'
import { isEventActive, useObserverLive } from '../observer/useObserver'
import { worldActivity } from '@tibia100/tibia-observer'
import { activityOffers, raidOf } from '../lib/observerLinks'
import { markSeen, type RaidAlarmMode, type RaidRow, type RaidSeen } from '../lib/raidAlarm'

export type CheckerPrefs = {
  /** Manual boot time (server time), used when `bootMode` is 'manual'. */
  boot: string
  /** 'auto': the boot the server-save watcher saw for `world` (10:00 until it has one). */
  bootMode: 'auto' | 'manual'
  /** World the checker follows ('' = your first world). */
  world: string
  bewitched: boolean
  /** Creatures with the alarm on (off by default). */
  alarms: string[]
  sound: AlarmSound
  volume: number
  repeats: number
  /** Seconds before the check to sound the alarm. */
  lead: number
  /** Sound for raids on the world (Observer): none, ones that may bring something missing, or all. */
  raidAlarm: RaidAlarmMode
}

const sameWorld = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const PREFS_KEY = 'ttf.creatureChecker.v1'
const DEFAULT_PREFS: CheckerPrefs = {
  boot: formatBootTime(DEFAULT_BOOT),
  bootMode: 'auto',
  world: '',
  bewitched: false,
  alarms: [],
  sound: 'pulse',
  volume: 70,
  repeats: 1,
  lead: 0,
  raidAlarm: 'off',
}

function loadPrefs(): CheckerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<CheckerPrefs>) }
  } catch {
    /* storage unavailable */
  }
  return DEFAULT_PREFS
}

const RAID_SEEN_KEY = 'ttf.raidAlarm.seen.v1'

function loadRaidSeen(): RaidSeen {
  try {
    const raw = localStorage.getItem(RAID_SEEN_KEY)
    if (raw) return JSON.parse(raw) as RaidSeen
  } catch {
    /* storage unavailable */
  }
  return {}
}

function saveRaidSeen(seen: RaidSeen) {
  try {
    localStorage.setItem(RAID_SEEN_KEY, JSON.stringify(seen))
  } catch {
    /* storage unavailable */
  }
}

function savePrefs(p: CheckerPrefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p))
  } catch {
    /* storage unavailable */
  }
}

export type CreatureCheckerState = {
  prefs: CheckerPrefs
  update: (patch: Partial<CheckerPrefs>) => void
  /** Clock, ticks every second. */
  now: number
  /** The world the checker follows. */
  world: string
  /** True when the world is locked to the active character's world. */
  worldLocked: boolean
  myWorlds: string[]
  allWorlds: string[]
  saveData: ServerSaveData | null
  saveLoading: boolean
  /** The boot the schedule uses (detected or set by hand). */
  boot: BootTime
  /** The boot is the detected one (not set by hand). */
  auto: boolean
  detected: DetectedBoot | null
  setManualBoot: (b: BootTime) => void
  observerBewitched: boolean
  /** The Bewitched run in progress by the catalog's dates, if any. */
  bewitchedRun: { startMs: number; endMs: number } | null
  /** Bewitched is on (by the switch, Observer, or its dates). */
  bewitched: boolean
  autoBewitched: boolean
  plan: ReturnType<typeof schedule>
  alarms: Set<string>
  alarmCount: number
  alarmOn: boolean
  /** Alarms are on but the browser blocks their sound until the page gets a click. */
  locked: boolean
  settings: AlarmSettings
  toggleAlarm: (id: string) => void
  allAlarmsOff: () => void
  /** Raids Observer reports on the world, with what each may bring the character. */
  raids: RaidRow[]
  /** The character the raids' offers are counted for (on the world), if any. */
  raidCharacterName: string | null
  /** Observer is linked and watches raids on the world. */
  raidsWatched: boolean
  observerLinked: boolean
  raidAlarmOn: boolean
  setRaidAlarm: (mode: RaidAlarmMode) => void
}

const CreatureCheckerContext = createContext<CreatureCheckerState | null>(null)

/** Ticks every `stepMs`, and on return to the tab. */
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

export function CreatureCheckerProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<CheckerPrefs>(loadPrefs)
  const update = useCallback((patch: Partial<CheckerPrefs>) => {
    setPrefs((p) => {
      const next = { ...p, ...patch }
      savePrefs(next)
      return next
    })
  }, [])
  const now = useNow()

  // ---- world and boot: detected from the server-save watcher, or set by hand ----
  const { data: saveData, loading: saveLoading } = useServerSave()
  const characters = useCharacters()
  const activeCharacter = useActiveCharacter()
  const { catalog } = useCatalogState()
  const myWorlds = useMemo(
    () => [...new Set(characters.map((c) => c.world.trim()).filter(Boolean))].sort(),
    [characters],
  )
  const allWorlds = useMemo(() => Object.keys(saveData?.worlds ?? {}).sort(), [saveData])
  const charWorld = activeCharacter?.world.trim() ?? ''
  const worldLocked = Boolean(charWorld)
  const world = charWorld || pickWorld(prefs.world, myWorlds, allWorlds)
  const prevCharWorld = useRef(charWorld)
  useEffect(() => {
    if (charWorld && charWorld !== prevCharWorld.current && prefs.bootMode === 'manual') {
      update({ bootMode: 'auto' })
    }
    prevCharWorld.current = charWorld
  }, [charWorld, prefs.bootMode, update])
  const detected = detectedBoot(saveData, world, now)
  const auto = prefs.bootMode === 'auto'
  const boot: BootTime = auto ? (detected?.boot ?? DEFAULT_BOOT) : (parseBootTime(prefs.boot) ?? DEFAULT_BOOT)
  const setManualBoot = useCallback((b: BootTime) => update({ boot: formatBootTime(b), bootMode: 'manual' }), [update])

  // Bewitched turns on by itself in its yearly window (the catalog's TibiaWiki dates) or when
  // Observer (once linked) reports it; the switch covers CipSoft moving it.
  const live = useObserverLive()
  const observerBewitched = isEventActive(live.all, 'bewitched')
  const bewitchedRun = eventRunAt(catalog?.event?.find((e) => e.key === 'bewitched')?.windows ?? [], now)
  const autoBewitched = observerBewitched || bewitchedRun !== null
  const bewitched = prefs.bewitched || autoBewitched
  const events = useMemo(() => new Set(bewitched ? ['bewitched'] : []), [bewitched])
  const plan = schedule(boot, now, { events })
  const alarms = useMemo(() => new Set(prefs.alarms), [prefs.alarms])

  // ---- alarm: on while any listed creature has its bell on ----
  const scheduler = useRef<AlarmScheduler | null>(null)
  scheduler.current ??= new AlarmScheduler()
  const alarmCount = plan.checks.filter((c) => alarms.has(c.check.id)).length
  const alarmOn = alarmCount > 0
  const settings: AlarmSettings = { sound: prefs.sound, volume: prefs.volume, repeats: prefs.repeats }

  // ---- raids on the world (Observer), and their alarm ----
  const raidCharacter =
    activeCharacter && sameWorld(activeCharacter.world, world)
      ? activeCharacter
      : (characters.find((c) => sameWorld(c.world, world)) ?? null)
  const raids = useMemo<RaidRow[]>(() => {
    if (!catalog || !world) return []
    return worldActivity(live.all, world, now)
      .filter((item) => item.kind === 'raid' && !item.ended)
      .map((item) => {
        const offers = activityOffers(catalog, item, raidCharacter ?? undefined)
        return { item, offers, missing: offers.filter((o) => !o.owned).length, name: raidOf(catalog, item)?.name }
      })
    // `now` only matters for "announced" vs "started"; re-run with each poll and minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, world, live.all, raidCharacter, Math.floor(now / 60_000)])
  const raidsWatched = live.linked && (live.state?.watch.raid ?? []).some((w) => sameWorld(w, world))
  const raidAlarmOn = prefs.raidAlarm !== 'off' && live.linked
  const raidScheduler = useRef<AlarmScheduler | null>(null)
  raidScheduler.current ??= new AlarmScheduler()
  // Nothing to queue ahead (Observer tells us as it happens); running keeps audio alive in a
  // background tab so the sound below can play.
  useEffect(() => {
    if (raidAlarmOn) raidScheduler.current!.start(() => [], settings)
    else raidScheduler.current!.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raidAlarmOn])
  useEffect(() => () => raidScheduler.current?.stop(), [])
  const raidSeen = useRef<RaidSeen | null>(null)
  useEffect(() => {
    raidSeen.current ??= loadRaidSeen()
    const { seen, fresh } = markSeen(raidSeen.current, raids, raidAlarmOn ? prefs.raidAlarm : 'off', Date.now())
    if (seen === raidSeen.current) return
    raidSeen.current = seen
    saveRaidSeen(seen)
    if (fresh.length) previewAlarm(settings)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raids, prefs.raidAlarm, raidAlarmOn])
  const setRaidAlarm = (mode: RaidAlarmMode) => {
    unlockAudio()
    update({ raidAlarm: mode })
  }

  const locked = useAudioLocked(alarmOn || raidAlarmOn)

  // Alarm instants for the next hours, for every creature with sound on.
  const alarmKey = `${formatBootTime(boot)}|${bewitched}|${prefs.alarms.join(',')}|${prefs.sound}|${prefs.volume}|${prefs.repeats}|${prefs.lead}`
  useEffect(() => {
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
    if (alarmOn) scheduler.current!.start(alarmTimes, settings)
    else scheduler.current!.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alarmKey, alarmOn])
  useEffect(() => () => scheduler.current?.stop(), [])

  const toggleAlarm = (id: string) => {
    unlockAudio() // a click: lets the browser start audio
    update({ alarms: alarms.has(id) ? prefs.alarms.filter((x) => x !== id) : [...prefs.alarms, id] })
  }
  const allAlarmsOff = () => update({ alarms: [] })

  const value: CreatureCheckerState = {
    prefs,
    update,
    now,
    world,
    worldLocked,
    myWorlds,
    allWorlds,
    saveData,
    saveLoading,
    boot,
    auto,
    detected,
    setManualBoot,
    observerBewitched,
    bewitchedRun,
    bewitched,
    autoBewitched,
    plan,
    alarms,
    alarmCount,
    alarmOn,
    locked,
    settings,
    toggleAlarm,
    allAlarmsOff,
    raids,
    raidCharacterName: raidCharacter?.name ?? null,
    raidsWatched,
    observerLinked: live.linked,
    raidAlarmOn,
    setRaidAlarm,
  }
  return <CreatureCheckerContext.Provider value={value}>{children}</CreatureCheckerContext.Provider>
}

/** The creature checker's settings and alarms (see `CreatureCheckerProvider`). */
export function useCreatureChecker(): CreatureCheckerState {
  const v = useContext(CreatureCheckerContext)
  if (!v) throw new Error('useCreatureChecker outside CreatureCheckerProvider')
  return v
}
