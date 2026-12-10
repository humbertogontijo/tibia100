/**
 * Light or dark: the visitor's choice (kept in this browser, an account setting), else the
 * system's. `index.html` sets it before first paint; this keeps the header's toggle and the
 * account page's in step.
 */
import { useEffect, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

const KEY = 'ttf.theme'
const listeners = new Set<() => void>()

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function read(): Theme {
  try {
    const t = localStorage.getItem(KEY)
    if (t === 'light' || t === 'dark') return t
  } catch {
    /* storage blocked */
  }
  return systemTheme()
}

let current: Theme | null = null

export function setTheme(next: Theme) {
  current = next
  try {
    localStorage.setItem(KEY, next)
  } catch {
    /* storage blocked */
  }
  for (const l of listeners) l()
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useTheme(): [Theme, (next: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, () => (current ??= read()), () => 'dark' as Theme)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  return [theme, setTheme]
}
