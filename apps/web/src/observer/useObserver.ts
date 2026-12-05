/**
 * Observer's active notifications on the site, through the extension. The extension's background
 * polls Observer and keeps the latest answer; this reads that copy and re-reads it when the
 * content script says it changed. No timers here, and one Observer poll however many tabs are open.
 * Without the extension, or before an account is linked, it's simply empty.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { AllNotifications, ObserverState } from '@tibia100/tibia-observer'
import { onExtensionChange, pageSend, useExtension } from './bridge'

export type ObserverLive = {
  /** Linked and the session works: `all` is what Observer has active. */
  linked: boolean
  all: AllNotifications | null
  /** When the extension last got `all` from Observer. */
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

/** Read state and the latest notifications from the extension (cheap: no Observer call). */
function load(): Promise<void> {
  if (inflight) {
    again = true
    return inflight
  }
  inflight = (async () => {
    try {
      const state = await pageSend({ type: 'state' })
      const linked = state.linked && !state.expired && state.hostAccess.observer
      const live = linked ? await pageSend({ type: 'live' }) : null
      publish({ linked, all: live?.all ?? null, at: live?.at ?? null, state })
    } catch {
      // Older extension, no host access: keep what we had rather than show an error.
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
  stopListening ??= onExtensionChange(() => void load())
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
  const version = useExtension()
  const live = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY)
  useEffect(() => {
    if (version && !loaded) void load()
  }, [version])
  return version ? live : EMPTY
}

/**
 * Whether Observer reports an event whose title or subtitle mentions `name` (case-insensitive).
 * Loose on purpose: we haven't seen how Observer titles every event ("Bewitched", "World Quest: …").
 */
export function isEventActive(all: AllNotifications | null, name: string): boolean {
  const n = name.toLowerCase()
  return (all?.events ?? []).some((e) => `${e.eventTitle ?? ''} ${e.eventSubtitle ?? ''}`.toLowerCase().includes(n))
}
