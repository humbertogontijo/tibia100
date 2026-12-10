/** Small pieces the Observer screens share: loading state, error banner, labels. */
import { useCallback, useEffect, useState } from 'react'
import { IconAlert } from '../components/icons'
import { t, type MessageKey } from '../i18n'

/** Labels for the Observer rule fields (news, forum, events, raids, training), by field key. */
export const fieldLabel = (k: string) => t(`obsField.${k}` as MessageKey)
export const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
export const titleCase = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  // The caller's `deps` stand for what `load` reads, as with useCallback itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(load, deps)
  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    run().then(
      (d) => {
        setData(d)
        setLoading(false)
      },
      (e: unknown) => {
        setError(message(e))
        setLoading(false)
      },
    )
  }, [run])
  useEffect(reload, [reload])
  return { data, error, loading, reload }
}

export function ErrorBanner({ error }: { error: string | null }) {
  if (!error) return null
  return (
    <div className="banner banner-danger" role="alert">
      <IconAlert />
      <span>{error}</span>
    </div>
  )
}

export function ChipToggles<T extends string | number>({
  items,
  selected,
  onChange,
  dim,
  disabled,
}: {
  items: { id: T; label: string }[]
  selected: readonly T[]
  onChange: (next: T[]) => void
  dim?: (id: T) => boolean
  disabled?: boolean
}) {
  const set = new Set(selected)
  return (
    <div className="chips">
      {items.map((it) => (
        <button
          key={String(it.id)}
          type="button"
          className={`chip${dim?.(it.id) ? ' obs-dim' : ''}`}
          aria-pressed={set.has(it.id)}
          disabled={disabled}
          onClick={() => onChange(set.has(it.id) ? selected.filter((x) => x !== it.id) : [...selected, it.id])}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}
