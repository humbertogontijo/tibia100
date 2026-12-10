/**
 * Notifications, for the whole site. Tibia100 notifies by sound only, while one of its tabs is open
 * (it can be in the background). Each kind of notification has its own sound settings.
 *
 * - Global: monster checks (the bells in the monster checker) sound before each check.
 * - Per character: raids. Each character picks which raids on its world sound; one raid sounds once
 *   however many characters want it (see `lib/raidAlarm`).
 *
 * Every raid that comes up for the alarm goes in the notification history (see `lib/notificationLog`),
 * so a player who only heard the bell can see what it was.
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
  raidKey,
  raidQualifies,
  type RaidAlarmMode,
  type RaidRow,
  type RaidSeen,
  type RaidWatch,
} from '../lib/raidAlarm'
import { useObserverLive } from '../observer/useObserver'
import {
  addEntries,
  markRead as markEntriesRead,
  refreshEntries,
  unreadCount,
  type EntryDetails,
  type NotificationEntry,
} from '../lib/notificationLog'

export type NotificationKind = 'creature' | 'raid'

type NotificationPrefs = {
  /** How each kind sounds. */
  sounds: Record<NotificationKind, AlarmSettings>
  /** Seconds before a monster check to sound. */
  creatureLead: number
  /** Raid alarm per character id; one without an entry gets `DEFAULT_RAID_ALARM`. */
  raids: Record<string, RaidAlarmMode>
  /** Paused per kind: nothing sounds while paused, and raids that come up meanwhile never sound later. */
  paused: Record<NotificationKind, boolean>
}

const PREFS_KEY = 'ttf.notifications.v1'
const SEEN_KEY = 'ttf.raidAlarm.seen.v2'
const SEEN_LOCK = 'tibia100:raid-alarm'
const LOG_KEY = 'ttf.notifications.log.v1'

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

const loadLog = (): NotificationEntry[] => readJson<NotificationEntry[]>(LOG_KEY) ?? []

/** Run `fn` under the raid alarm's Web Lock (one tab at a time), or right away without one. */
function locked<T>(fn: () => T): Promise<T> {
  if (typeof navigator !== 'undefined' && navigator.locks?.request) return navigator.locks.request(SEEN_LOCK, fn)
  return Promise.resolve(fn())
}

/**
 * Mark `keys` seen, log the ones no tab had seen yet (from `entry`), and return them. Runs under a
 * Web Lock and re-reads storage inside it, so when every open tab hears about the same raid only
 * one of them sounds and logs it.
 */
function claimRaids(keys: string[], now: number, entry: (key: string) => NotificationEntry): Promise<string[]> {
  return locked(() => {
    const before = readJson<RaidSeen>(SEEN_KEY) ?? {}
    const { seen, fresh } = markSeen(before, keys, now)
    if (seen !== before) writeJson(SEEN_KEY, seen)
    if (fresh.length) writeJson(LOG_KEY, addEntries(loadLog(), fresh.map(entry), now))
    return fresh
  })
}

/** Apply `fn` to the stored history (under the lock, so tabs don't overwrite each other). */
function changeLog(fn: (log: NotificationEntry[]) => NotificationEntry[]): Promise<NotificationEntry[]> {
  return locked(() => {
    const before = loadLog()
    const next = fn(before)
    if (next !== before) writeJson(LOG_KEY, next)
    return next
  })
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

type NotificationsState = {
  prefs: NotificationPrefs
  setSound: (kind: NotificationKind, patch: Partial<AlarmSettings>) => void
  setMonsterLead: (seconds: number) => void
  setRaidAlarm: (characterId: string, mode: RaidAlarmMode) => void
  /** Turn every character's raid alarm off. */
  clearRaidAlarms: () => void
  setPaused: (kind: NotificationKind, paused: boolean) => void
  /** Observer is linked: raids sound as this account's rules report them (without, as other players' do). */
  observerLinked: boolean
  /** Your characters (with a world), each with its raid alarm. */
  raids: CharacterRaids[]
  /** Some character's raid alarm is on: raid alarms are set, whether or not paused. */
  raidWatching: boolean
  /** The raid alarm is set and paused: no raid sounds until resumed. */
  raidPaused: boolean
  /** The raid alarm is set, on and sounding (`raidWatching` and not paused). */
  raidAlarmOn: boolean
  /** The raid alarm is on but the browser blocks sound until the page gets a click. */
  raidLocked: boolean
  /** What sounded lately, newest first. */
  history: NotificationEntry[]
  /** How many of `history` are unread. */
  unread: number
  /** Mark these entries (by key; every one when omitted) read. */
  markRead: (keys?: string[]) => void
  /** Forget the history. */
  clearHistory: () => void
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
  const [history, setHistory] = useState<NotificationEntry[]>(loadLog)
  // Another tab changed them.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === PREFS_KEY || e.key === null) setPrefs(loadPrefs())
      if (e.key === LOG_KEY || e.key === null) setHistory(loadLog())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])
  const setSound = useCallback(
    (kind: NotificationKind, patch: Partial<AlarmSettings>) =>
      change((p) => ({ ...p, sounds: { ...p.sounds, [kind]: { ...p.sounds[kind], ...patch } } })),
    [change],
  )
  const setMonsterLead = useCallback((creatureLead: number) => change((p) => ({ ...p, creatureLead })), [change])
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

  // Without Observer linked too: `live.all` then has the raids other players' polls report.
  const raidWatching = raids.some((r) => r.mode !== 'off')
  const raidPaused = raidWatching && prefs.paused.raid
  const raidAlarmOn = raidWatching && !prefs.paused.raid
  // Nothing to queue ahead (Observer tells us as it happens); running keeps audio alive in a
  // background tab so the sound below can play.
  const keepAlive = useRef<AlarmScheduler | null>(null)
  keepAlive.current ??= new AlarmScheduler()
  useEffect(() => {
    if (raidAlarmOn) keepAlive.current!.start(() => [], prefs.sounds.raid)
    else keepAlive.current!.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the raid sound is read as the keep-alive starts
  }, [raidAlarmOn])
  useEffect(() => () => keepAlive.current?.stop(), [])

  const raidLocked = useAudioLocked(raidAlarmOn)
  const raidSound = useRef(prefs.sounds.raid)
  raidSound.current = prefs.sounds.raid
  const raidPausedNow = useRef(prefs.paused.raid)
  raidPausedNow.current = prefs.paused.raid
  // What Observer says about each raid on your characters' worlds now, by `raidKey`, and who wants it.
  const raidInfo = useMemo(() => {
    const info = new Map<string, EntryDetails & { world: string; raidId: string; characters: string[] }>()
    for (const w of raids)
      for (const row of w.raids) {
        if (!row.item.raidId) continue
        const key = raidKey(w.world, row.item.raidId)
        const prev = info.get(key)
        const wants = raidQualifies(row, w.mode)
        info.set(key, {
          world: w.world,
          raidId: row.item.raidId,
          area: row.item.area || undefined,
          subarea: row.item.subarea || undefined,
          name: row.name,
          start: row.item.start || undefined,
          characters: [...(prev?.characters ?? []), ...(wants ? [w.character.id] : [])],
        })
      }
    return info
  }, [raids])
  const raidInfoNow = useRef(raidInfo)
  raidInfoNow.current = raidInfo

  // Raids are claimed even while paused, so a resumed alarm doesn't sound what came up meanwhile.
  const due = raidWatching ? qualifyingRaids(raids) : []
  const dueKey = due.join(',')
  useEffect(() => {
    // Only a tab that can play claims a raid; a blocked one leaves it to another tab, or claims
    // it once it gets a click (late beats never).
    if (!due.length || (!prefs.paused.raid && (raidLocked || audioLocked()))) return
    const silent = prefs.paused.raid
    const now = Date.now()
    const entry = (key: string): NotificationEntry => {
      const { world = '', raidId = '', characters = [], ...details } = raidInfoNow.current.get(key) ?? {}
      return { key, kind: 'raid', at: now, world, raidId, characters, ...details, ...(silent ? { silent } : {}), read: false }
    }
    // Not cancelled when `due` changes meanwhile: the claim already marked these seen.
    void claimRaids(due, now, entry).then((fresh) => {
      if (!fresh.length) return
      setHistory(loadLog())
      if (!raidPausedNow.current) previewAlarm(raidSound.current)
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `dueKey` stands for `due`; the rest is read through refs
  }, [dueKey, raidLocked, prefs.paused.raid])

  // Keep logged raids' details current: the bell rings when the area is announced, the raid's
  // name comes an hour later.
  const detailsKey = [...raidInfo].map(([k, d]) => `${k}:${d.area}:${d.subarea}:${d.name}:${d.start}`).join(',')
  useEffect(() => {
    if (!history.some((e) => raidInfo.has(e.key))) return
    void changeLog((log) => refreshEntries(log, raidInfo)).then(setHistory)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `detailsKey` stands for `raidInfo`, `history.length` for `history`
  }, [detailsKey, history.length])

  const markRead = useCallback((keys?: string[]) => {
    void changeLog((log) => markEntriesRead(log, keys)).then(setHistory)
  }, [])
  const clearHistory = useCallback(() => {
    void changeLog((log) => (log.length ? [] : log)).then(setHistory)
  }, [])

  const value: NotificationsState = {
    prefs,
    setSound,
    setMonsterLead,
    setRaidAlarm,
    clearRaidAlarms,
    setPaused,
    observerLinked: live.linked,
    raids,
    raidWatching,
    raidPaused,
    raidAlarmOn,
    raidLocked,
    history,
    unread: unreadCount(history),
    markRead,
    clearHistory,
  }
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
}

/** Notification settings and the raid alarm (see `NotificationsProvider`). */
export function useNotifications(): NotificationsState {
  const v = useContext(NotificationsContext)
  if (!v) throw new Error('useNotifications outside NotificationsProvider')
  return v
}
