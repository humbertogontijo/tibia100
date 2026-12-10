/**
 * Whether the browser refused to save something (storage full, or blocked in a private window).
 * The stores that hold what the visitor typed (characters, collections) report here, keep their
 * change in memory for the page, and the layout warns until a later save goes through.
 */
import { useSyncExternalStore } from 'react'

const failing = new Set<string>()
const listeners = new Set<() => void>()
let snapshot = false

function emit() {
  const next = failing.size > 0
  if (next === snapshot) return
  snapshot = next
  for (const l of listeners) l()
}

/** Record whether the latest save of `key` reached storage. */
export function reportSave(key: string, ok: boolean): void {
  if (ok) failing.delete(key)
  else failing.add(key)
  emit()
}

/** True while some store holds changes the browser didn't save. */
export const hasUnsavedChanges = () => snapshot

/** {@link hasUnsavedChanges}, re-rendering when it changes. */
export function useUnsavedChanges(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => snapshot,
    () => false,
  )
}
