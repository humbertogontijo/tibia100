/**
 * Observer's active notifications on the site. The engine's polling tab keeps the latest answer;
 * this reads that copy and re-reads it when it changes. No timers here, and one Observer poll however
 * many tabs are open. Before an account is linked it holds what other players' polls saw today.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { AllNotifications, ObserverState } from '@tibia100/tibia-observer'
import { observerSend as pageSend, onObserverChange } from './engine'

export type ObserverLive = {
  /** Linked and the session works. */
  linked: boolean
  /**
   * What Observer has active: linked, the account's answer with what other players' polls saw on
   * the site's worlds today merged in (`shared: true`); not linked, those shared world facts alone.
   */
  all: AllNotifications | null
  /** When `all` was last fetched from Observer. */
  at: string | null
  state: ObserverState | null
}

const EMPTY: ObserverLive = { linked: false, all: null, at: null, state: null }

let snapshot: ObserverLive = EMPTY
let loaded = false
let inflight: Promise<void> | null = null
let again = false
const listeners = new Set<() => void>()

function publish(next: ObserverLive) {
  snapshot = next
  for (const l of listeners) l()
}

/** Read state and the latest notifications from the engine (cheap: no Observer call). */
function load(): Promise<void> {
  if (inflight) {
    again = true
    return inflight
  }
  inflight = (async () => {
    try {
      const state = await pageSend({ type: 'state' })
      const linked = state.linked && !state.expired
      // Not linked, it's the shared answer: other players' reports of today's world facts.
      const live = await pageSend({ type: 'live' })
      publish({ linked, all: live?.all ?? null, at: live?.at ?? null, state })
    } catch {
      // Offline or Observer down: keep what we had rather than show an error.
    } finally {
      loaded = true
      inflight = null
      if (again) {
        again = false
        void load()
      }
    }
  })()
  return inflight
}

let stopListening: (() => void) | null = null

function subscribe(fn: () => void) {
  listeners.add(fn)
  stopListening ??= onObserverChange(() => void load())
  return () => {
    listeners.delete(fn)
    if (!listeners.size) {
      stopListening?.()
      stopListening = null
      // Changes went unheard from here on; the next component to mount reads afresh.
      loaded = false
    }
  }
}

export function useObserverLive(): ObserverLive {
  const live = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY)
  useEffect(() => {
    if (!loaded) void load()
  }, [])
  return live
}

/**
 * Whether Observer reports an event whose title or subtitle mentions `name` (case-insensitive).
 * Loose on purpose: we haven't seen how Observer titles every event ("Bewitched", "World Quest: …").
 */
export function isEventActive(all: AllNotifications | null, name: string): boolean {
  const n = name.toLowerCase()
  return (all?.events ?? []).some((e) => `${e.eventTitle ?? ''} ${e.eventSubtitle ?? ''}`.toLowerCase().includes(n))
}
