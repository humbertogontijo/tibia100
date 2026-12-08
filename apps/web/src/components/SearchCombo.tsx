/**
 * A search box with its own suggestion list (instead of the browser's `<datalist>`, which can't be
 * styled): each suggestion can carry a picture, a hint and a tag. Typing only filters; a
 * suggestion is taken by clicking it or with Enter.
 */
import { useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { IconSearch, IconX } from './icons'

export type ComboOption = {
  id: string
  label: string
  /** Shown after the label, muted (e.g. where it is). */
  hint?: string
  /** A short tag at the end (e.g. "NPC"). */
  tag?: string
}

export function SearchCombo<T extends ComboOption>({
  value,
  onInput,
  onPick,
  onClear,
  options,
  icon,
  placeholder,
  label,
  clearLabel,
  disabled,
  max = 40,
}: {
  value: string
  onInput: (text: string) => void
  onPick: (option: T) => void
  /** Shows a clear button while there is text. */
  onClear?: () => void
  options: T[]
  /** The picture for a suggestion; only called for the suggestions shown. */
  icon?: (option: T) => ReactNode
  placeholder?: string
  label: string
  clearLabel?: string
  disabled?: boolean
  max?: number
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const listRef = useRef<HTMLUListElement>(null)

  // Names starting with the text first, then words starting with it, then anywhere.
  const shown = useMemo(() => {
    const q = value.trim().toLowerCase()
    if (!q) return options.slice(0, max)
    const ranked: [number, T][] = []
    for (const o of options) {
      const name = o.label.toLowerCase()
      const at = name.indexOf(q)
      if (at < 0) continue
      ranked.push([at === 0 ? 0 : name[at - 1] === ' ' ? 1 : 2, o])
    }
    ranked.sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label))
    return ranked.slice(0, max).map(([, o]) => o)
  }, [value, options, max])

  const take = (o: T) => {
    onPick(o)
    setOpen(false)
  }
  const move = (to: number) => {
    setActive(to)
    listRef.current?.children[to]?.scrollIntoView({ block: 'nearest' })
  }
  const visible = open && shown.length > 0 && !(shown.length === 1 && shown[0]!.label === value)

  return (
    <div className={`search-combo${visible ? ' open' : ''}`}>
      <span className="search-combo-icon" aria-hidden="true">
        <IconSearch />
      </span>
      <input
        className="input"
        role="combobox"
        aria-label={label}
        aria-expanded={visible}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={visible ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => {
          onInput(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return setOpen(false)
          if (!visible) {
            if (e.key === 'ArrowDown') setOpen(true)
            return
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            move(Math.min(shown.length - 1, active + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            move(Math.max(0, active - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            take(shown[active]!)
          }
        }}
      />
      {onClear && value && !disabled && (
        <button
          type="button"
          className="search-combo-clear"
          aria-label={clearLabel ?? label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onClear()
            setOpen(false)
          }}
        >
          <IconX />
        </button>
      )}
      {visible && (
        <ul className="search-combo-list" id={listId} role="listbox" aria-label={label} ref={listRef}>
          {shown.map((o, i) => (
            <li
              key={o.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown, so the input keeps focus and doesn't close the list first
              onMouseDown={(e) => {
                e.preventDefault()
                take(o)
              }}
              onMouseEnter={() => setActive(i)}
            >
              {icon && <span className="search-combo-art">{icon(o)}</span>}
              <span className="search-combo-text">
                <span className="search-combo-label">{o.label}</span>
                {o.hint && <span className="search-combo-hint">{o.hint}</span>}
              </span>
              {o.tag && <span className="search-combo-tag">{o.tag}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
