/**
 * Site translations: English, Spanish and Brazilian Portuguese.
 *
 * No provider: the chosen language lives in a module-level store (saved per browser), so code
 * outside React (planner reasons, insights) can call `t` too. Components call `useT()`, which
 * re-renders them when the language changes. Game content (monster, boss, achievement and title
 * names) comes from TibiaWiki and stays in English, like the game itself.
 */
import { Fragment, useSyncExternalStore, type ReactNode } from 'react'
import { en, type Messages } from './en'

export type Lang = 'en' | 'es' | 'pt'
export type MessageKey = keyof typeof en
type Vars = Record<string, string | number>

export const LANGS: { code: Lang; label: string; short: string; locale: string }[] = [
  { code: 'en', label: 'English', short: 'EN', locale: 'en-US' },
  { code: 'es', label: 'Español', short: 'ES', locale: 'es' },
  { code: 'pt', label: 'Português (Brasil)', short: 'PT', locale: 'pt-BR' },
]

/** English is built in; the others load when picked (see `loadLang`). */
const DICTS: Partial<Record<Lang, Messages>> = { en }
const LOADERS: Record<Exclude<Lang, 'en'>, () => Promise<Messages>> = {
  es: () => import('./es').then((m) => m.es),
  pt: () => import('./pt').then((m) => m.pt),
}
const loading = new Map<Lang, Promise<void>>()

/** Fetch `lang`'s messages once. Until they arrive, `t` answers in English. */
function loadLang(lang: Lang): Promise<void> {
  if (DICTS[lang]) return Promise.resolve()
  let p = loading.get(lang)
  if (!p) {
    p = LOADERS[lang as Exclude<Lang, 'en'>]().then(
      (dict) => {
        DICTS[lang] = dict
      },
      (err: unknown) => {
        loading.delete(lang)
        throw err
      },
    )
    loading.set(lang, p)
  }
  return p
}
const KEY = 'tibia100.lang'
const listeners = new Set<() => void>()

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved === 'en' || saved === 'es' || saved === 'pt') return saved
  } catch {
    /* storage blocked */
  }
  const langs = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language])
  for (const l of langs) {
    const base = l?.toLowerCase().split('-')[0]
    if (base === 'pt' || base === 'es' || base === 'en') return base
  }
  return 'en'
}

/** The language shown: switched only once its messages are loaded. */
let current: Lang = 'en'
/** The language last asked for (a slow load doesn't override a later pick). */
let wanted: Lang = 'en'

/** Show `lang` as soon as its messages are here; English stays if they can't load. */
function apply(lang: Lang): Promise<void> {
  wanted = lang
  return loadLang(lang).then(
    () => {
      if (wanted !== lang || current === lang) return
      current = lang
      syncDocument()
      for (const l of listeners) l()
    },
    () => {},
  )
}

syncDocument()

/** The saved language's messages; `main.tsx` waits for them so the first paint isn't in English. */
export const langReady: Promise<void> = apply(detect())

function syncDocument() {
  if (typeof document !== 'undefined') document.documentElement.lang = locale()
}


/** BCP 47 locale for `Intl` / `toLocaleString`. */
export function locale(lang: Lang = current): string {
  return LANGS.find((l) => l.code === lang)!.locale
}

export function setLang(next: Lang) {
  if (next === wanted) return
  try {
    localStorage.setItem(KEY, next)
  } catch {
    // Not saved; it still applies until the page reloads.
  }
  void apply(next)
}

function subscribe(l: () => void) {
  listeners.add(l)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) void apply(detect())
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(l)
    window.removeEventListener('storage', onStorage)
  }
}

const pluralRules = new Map<Lang, Intl.PluralRules>()

function pick(value: Messages[MessageKey] | undefined, vars?: Vars): string | undefined {
  if (value == null) return undefined
  if (typeof value === 'string') return value
  const n = Number(vars?.n ?? 0)
  let rules = pluralRules.get(current)
  if (!rules) pluralRules.set(current, (rules = new Intl.PluralRules(locale())))
  // CLDR puts 0 in Portuguese's "one"; "0 personagens" reads better.
  const form = n !== 0 && rules.select(n) === 'one' ? value.one : value.other
  return form ?? value.other ?? value.one
}

function fill(s: string, vars?: Vars): string {
  if (!vars) return s
  return s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = vars[k]
    if (v === undefined) return m
    return typeof v === 'number' ? v.toLocaleString(locale()) : v
  })
}

function message(key: MessageKey, vars?: Vars): string {
  const raw = pick(DICTS[current]?.[key] ?? en[key], vars)
  // Missing during hot reload (or a bad cast): show the key rather than crashing the tree.
  return fill(raw ?? String(key), vars)
}

/**
 * Translate `key` into the current language. `{name}` placeholders are filled from `vars`
 * (numbers formatted for the locale); plural messages pick their form from `vars.n`.
 */
export function t(key: MessageKey, vars?: Vars): string {
  return message(key, vars)
}

/** Like `t`, for messages with React nodes (links, bold) in their placeholders. */
export function tr(key: MessageKey, vars: Record<string, ReactNode>): ReactNode {
  const plain: Vars = {}
  for (const [k, v] of Object.entries(vars)) if (typeof v === 'string' || typeof v === 'number') plain[k] = v
  const s = message(key, plain)
  const parts = s.split(/\{(\w+)\}/g)
  return parts.map((p, i) => {
    if (i % 2 === 0) return p
    const v = vars[p]
    if (v === undefined) return `{${p}}`
    return <Fragment key={i}>{typeof v === 'number' ? v.toLocaleString(locale()) : v}</Fragment>
  })
}

/** Locale-formatted number. */
export function fmt(n: number, opts?: Intl.NumberFormatOptions): string {
  return n.toLocaleString(locale(), opts)
}

/** Locale-formatted date. */
export function fmtDate(d: Date | number | string, opts?: Intl.DateTimeFormatOptions): string {
  return new Date(d).toLocaleDateString(locale(), opts)
}

/** Subscribe the component to language changes; returns the current language. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, () => current, () => 'en' as Lang)
}

/** `t` for components: re-renders them when the language changes. */
export function useT(): typeof t {
  useLang()
  return t
}

/**
 * A label table whose values translate on read: `labels({ a: 'key.a' }).a` is `t('key.a')` in the
 * current language. Lets module-level `Record<K, string>` tables stay tables.
 */
export function labels<K extends string>(keys: Record<K, MessageKey>): Record<K, string> {
  const out = {} as Record<K, string>
  for (const k of Object.keys(keys) as K[]) Object.defineProperty(out, k, { get: () => t(keys[k]), enumerable: true })
  return out
}
