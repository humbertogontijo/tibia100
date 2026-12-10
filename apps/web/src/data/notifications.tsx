/**
 * Notifications, for the whole site. Tibia100 notifies by sound only, while one of its tabs is open
 * (it can be in the background). Each kind of notification has its own sound settings.
 *
 * - Global: creature checks (the bells in the creature checker) sound before each check.
 * - Per character: raids. Each character picks which raids on its world sound; one raid sounds once
 *   however many characters want it (see `lib/raidAlarm`).
 *
 * The settings and the raid alarm live here, above the router, so they sound on every page.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { worldActivity } from '@tibia100/tibia-observer'
import { useCatalogState } from './CatalogProvider'
import { useCharacters, type Character } from './characters'
import { AlarmScheduler, audioLocked, onAudioStateChange, previewAlarm, unlockAudio, type AlarmSettings } from '../lib/alarm'
import { activityOffers, raidOf } from '../lib/observerLinks'
import {
  DEFAULT_RAID_ALARM,
  markSeen,
  qualifyingRaids,
  type RaidAlarmMode,
  type RaidRow,
  type RaidSeen,
  type RaidWatch,
} from '../lib/raidAlarm'
import { useObserverLive } from '../observer/useObserver'

export type NotificationKind = 'creature' | 'raid'
export const NOTIFICATION_KINDS: NotificationKind[] = ['creature', 'raid']

export type NotificationPrefs = {
  /** How each kind sounds. */
  sounds: Record<NotificationKind, AlarmSettings>
  /** Seconds before a creature check to sound. */
  creatureLead: number
  /** Raid alarm per character id; one without an entry gets `DEFAULT_RAID_ALARM`. */
  raids: Record<string, RaidAlarmMode>
  /** Paused per kind: nothing sounds while paused, and raids that come up meanwhile never sound later. */
  paused: Record<NotificationKind, boolean>
}

const PREFS_KEY = 'ttf.notifications.v1'
const SEEN_KEY = 'ttf.raidAlarm.seen.v2'
const SEEN_LOCK = 'tibia100:raid-alarm'

const DEFAULT_PREFS: NotificationPrefs = {
  sounds: {
    creature: { sound: 'pulse', volume: 70, repeats: 1 },
    raid: { sound: 'bell', volume: 70, repeats: 2 },
  },
  creatureLead: 0,
  raids: {},
  paused: { creature: false, raid: false },
}

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable */
  }
}

function loadPrefs(): NotificationPrefs {
  const saved = readJson<Partial<NotificationPrefs>>(PREFS_KEY)
  if (!saved) return DEFAULT_PREFS
  return {
    ...DEFAULT_PREFS,
    ...saved,
    sounds: {
      creature: { ...DEFAULT_PREFS.sounds.creature, ...saved.sounds?.creature },
      raid: { ...DEFAULT_PREFS.sounds.raid, ...saved.sounds?.raid },
    },
    raids: { ...saved.raids },
    paused: { ...DEFAULT_PREFS.paused, ...saved.paused },
  }
}

/**
 * Mark `keys` seen and return the ones no tab had seen yet. Runs under a Web Lock and re-reads
 * storage inside it, so when every open tab hears about the same raid only one of them sounds.
 */
function claimRaids(keys: string[], now: number): Promise<string[]> {
  const run = () => {
    const before = readJson<RaidSeen>(SEEN_KEY) ?? {}
    const { seen, fresh } = markSeen(before, keys, now)
    if (seen !== before) writeJson(SEEN_KEY, seen)
    return fresh
  }
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(SEEN_LOCK, run)
  return Promise.resolve(run())
}

/**
 * Whether the browser is holding audio back (no click on the page yet). While `active`, the
 * first click or key press anywhere unlocks it.
 */
export function useAudioLocked(active: boolean): boolean {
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

/** One character's raid alarm, with the raids on its world now and what each may bring it. */
export type CharacterRaids = RaidWatch & {
  character: Character
  /** Observer watches raids on the character's world (it had a free rule slot). */
  watched: boolean
}

export type NotificationsState = {
  prefs: NotificationPrefs
  setSound: (kind: NotificationKind, patch: Partial<AlarmSettings>) => void
  setCreatureLead: (seconds: number) => void
  setRaidAlarm: (characterId: string, mode: RaidAlarmMode) => void
  /** Turn every character's raid alarm off. */
  clearRaidAlarms: () => void
  setPaused: (kind: NotificationKind, paused: boolean) => void
  /** Observer is linked: raids can sound. */
  observerLinked: boolean
  /** Your characters (with a world), each with its raid alarm. */
  raids: CharacterRaids[]
  /** Some character's raid alarm is on (and Observer is linked): raid alarms are set, whether or not paused. */
  raidWatching: boolean
  /** The raid alarm is set and paused: no raid sounds until resumed. */
  raidPaused: boolean
  /** The raid alarm is set, on and sounding (`raidWatching` and not paused). */
  raidAlarmOn: boolean
  /** The raid alarm is on but the browser blocks sound until the page gets a click. */
  raidLocked: boolean
}

const NotificationsContext = createContext<NotificationsState | null>(null)

const sameWorld = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>(loadPrefs)
  const change = useCallback((fn: (p: NotificationPrefs) => NotificationPrefs) => {
    setPrefs((p) => {
      const next = fn(p)
      writeJson(PREFS_KEY, next)
      return next
    })
  }, [])
  // Another tab changed them.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PREFS_KEY || e.key === null) setPrefs(loadPrefs())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const setSound = useCallback(
    (kind: NotificationKind, patch: Partial<AlarmSettings>) =>
      change((p) => ({ ...p, sounds: { ...p.sounds, [kind]: { ...p.sounds[kind], ...patch } } })),
    [change],
  )
  const setCreatureLead = useCallback((creatureLead: number) => change((p) => ({ ...p, creatureLead })), [change])
  const setRaidAlarm = useCallback(
    (characterId: string, mode: RaidAlarmMode) => {
      unlockAudio() // a click: lets the browser start audio
      change((p) => ({ ...p, raids: { ...p.raids, [characterId]: mode } }))
    },
    [change],
  )
  const setPaused = useCallback(
    (kind: NotificationKind, paused: boolean) => {
      if (!paused) unlockAudio() // resuming is a click: lets the browser start audio
      change((p) => ({ ...p, paused: { ...p.paused, [kind]: paused } }))
    },
    [change],
  )

  // ---- raids on each character's world (Observer) ----
  const live = useObserverLive()
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  // "announced" vs "started" depends on the clock: re-run each minute as well as each poll.
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 15_000)
    return () => window.clearInterval(id)
  }, [])
  const watchedWorlds = live.state?.watch.raid
  const raids = useMemo<CharacterRaids[]>(() => {
    const now = minute * 60_000
    const byWorld = new Map<string, ReturnType<typeof worldActivity>>()
    return characters
      .filter((c) => c.source.kind !== 'shared' && c.world.trim())
      .map((character) => {
        const world = character.world.trim()
        const key = world.toLowerCase()
        if (!byWorld.has(key)) byWorld.set(key, worldActivity(live.all, world, now).filter((i) => i.kind === 'raid' && !i.ended))
        const rows: RaidRow[] = catalog
          ? byWorld.get(key)!.map((item) => {
              const offers = activityOffers(catalog, item, character)
              return { item, offers, missing: offers.filter((o) => !o.owned).length, name: raidOf(catalog, item)?.name }
            })
          : []
        return {
          character,
          world,
          mode: prefs.raids[character.id] ?? DEFAULT_RAID_ALARM,
          raids: rows,
          watched: (watchedWorlds ?? []).some((w) => sameWorld(w, world)),
        }
      })
  }, [characters, catalog, live.all, prefs.raids, watchedWorlds, minute])
  const clearRaidAlarms = useCallback(() => {
    change((p) => {
      const next = { ...p.raids }
      for (const r of raids) next[r.character.id] = 'off'
      return { ...p, raids: next }
    })
  }, [change, raids])

  const raidWatching = live.linked && raids.some((r) => r.mode !== 'off')
  const raidPaused = raidWatching && prefs.paused.raid
  const raidAlarmOn = raidWatching && !prefs.paused.raid
  // Nothing to queue ahead (Observer tells us as it happens); running keeps audio alive in a
  // background tab so the sound below can play.
  const keepAlive = useRef<AlarmScheduler | null>(null)
  keepAlive.current ??= new AlarmScheduler()
  useEffect(() => {
    if (raidAlarmOn) keepAlive.current!.start(() => [], prefs.sounds.raid)
    else keepAlive.current!.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raidAlarmOn])
  useEffect(() => () => keepAlive.current?.stop(), [])

  const raidLocked = useAudioLocked(raidAlarmOn)
  const raidSound = useRef(prefs.sounds.raid)
  raidSound.current = prefs.sounds.raid
  const raidPausedNow = useRef(prefs.paused.raid)
  raidPausedNow.current = prefs.paused.raid
  // Raids are claimed even while paused, so a resumed alarm doesn't sound what came up meanwhile.
  const due = raidWatching ? qualifyingRaids(raids) : []
  const dueKey = due.join(',')
  useEffect(() => {
    // Only a tab that can play claims a raid; a blocked one leaves it to another tab, or claims
    // it once it gets a click (late beats never).
    if (!due.length || (!prefs.paused.raid && (raidLocked || audioLocked()))) return
    // Not cancelled when `due` changes meanwhile: the claim already marked these seen.
    void claimRaids(due, Date.now()).then((fresh) => {
      if (fresh.length && !raidPausedNow.current) previewAlarm(raidSound.current)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dueKey, raidLocked, prefs.paused.raid])

  const value: NotificationsState = {
    prefs,
    setSound,
    setCreatureLead,
    setRaidAlarm,
    clearRaidAlarms,
    setPaused,
    observerLinked: live.linked,
    raids,
    raidWatching,
    raidPaused,
    raidAlarmOn,
    raidLocked,
  }
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

/** Notification settings and the raid alarm (see `NotificationsProvider`). */
export function useNotifications(): NotificationsState {
  const v = useContext(NotificationsContext)
  if (!v) throw new Error('useNotifications outside NotificationsProvider')
  return v
}
