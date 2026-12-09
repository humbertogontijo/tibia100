import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import { STEP_LABEL, STEP_MAX, type CreatureMetric } from '../data/catalog'
import { formatPct, tierOf, TIER_LABEL, type Tier } from '../lib/rarity'
import { IconCheck, IconX } from './icons'
import { fmt, useLang, useT } from '../i18n'

// ---- rarity ------------------------------------------------------------------------------

export function TierBadge({ pct, tier }: { pct?: number | null; tier?: Tier }) {
  useLang()
  const tr = tier ?? tierOf(pct ?? null)
  return <span className={`badge tier-${tr}`}>{TIER_LABEL[tr]}</span>
}

/** An empty slot tinted like the tier's, then the tier's name. */
export function TierKey({ tier }: { tier: Tier }) {
  useLang()
  return (
    <span className={`tier-key tier-${tier}`}>
      <span className="slot" style={{ '--slot': '16px' } as CSSProperties} aria-hidden />
      {TIER_LABEL[tier]}
    </span>
  )
}

export function RarityCell({ pct, count }: { pct: number | null; count?: number | null }) {
  const t = useT()
  const tr = tierOf(pct)
  return (
    <div className={`right tier-${tr}`}>
      <span
        className="pct small"
        title={`${TIER_LABEL[tr]} · ${pct == null ? t('ui.noneInSample') : t('ui.pctOfChars', { pct: fmt(pct, { maximumFractionDigits: 3 }) })}`}
      >
        {count != null && (
          <span className="count-chars">{t('ui.chars', { n: count })} · </span>
        )}
        {pct == null ? t('ui.noneSeen') : formatPct(pct)}
      </span>
      <div className="meter" aria-hidden>
        <span style={{ width: `${pct == null ? 0 : Math.max(2, Math.min(100, pct))}%` }} />
      </div>
      {count != null && (
        <span className="count-below small" aria-hidden>
          {t('ui.chars', { n: count })}
        </span>
      )}
    </div>
  )
}

/**
 * Bestiary / bosstiary progress as Tibia draws it: a segmented bar, one segment per step after the
 * first kill (bestiary: 3 stages + completed; bosstiary: Prowess, Expertise, Mastery), filled up to
 * the character's step and green once complete. With `onChange`, each segment sets that step
 * (clicking the last filled one steps back). Clicks don't reach the row.
 */
export function StepBar({
  metric,
  step,
  onChange,
  showLabel = true,
}: {
  metric: CreatureMetric
  /** undefined: not started, or unknown when `unknown`. */
  step: number | undefined
  onChange?: (step: number) => void
  showLabel?: boolean
}) {
  const t = useT()
  const max = STEP_MAX[metric]
  const done = step === max
  const label = step == null ? null : STEP_LABEL[metric][step]
  const segs = Array.from({ length: max }, (_, i) => i + 1)
  return (
    <span
      className={`step-bar${done ? ' done' : ''}${onChange ? ' editable' : ''}`}
      onClick={onChange ? (e) => e.stopPropagation() : undefined}
      role={onChange ? 'group' : 'img'}
      aria-label={onChange ? t('ui.progress') : t('ui.progressOf', { label: label ?? t('ui.none') })}
    >
      <span className="segs">
        {segs.map((s) => {
          const on = step != null && step >= s
          return onChange ? (
            <button
              key={s}
              type="button"
              className={`seg-step${on ? ' on' : ''}`}
              aria-pressed={on}
              aria-label={STEP_LABEL[metric][s]}
              title={STEP_LABEL[metric][s]}
              onClick={() => onChange(step === s ? s - 1 : s)}
            />
          ) : (
            <span key={s} className={`seg-step${on ? ' on' : ''}`} title={STEP_LABEL[metric][s]} />
          )
        })}
      </span>
      {showLabel && label && <span className="step-label">{label}</span>}
    </span>
  )
}

/** The explicit "I have this" control on rows and cards. Clicks don't reach the row. */
export function CheckButton({ on, label, onToggle }: { on: boolean; label: string; onToggle: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={label}
      title={on ? t('ui.haveThis') : t('ui.markYours')}
      className={on ? 'check check-btn on' : 'check check-btn'}
      onClick={(e) => {
        e.stopPropagation()
        onToggle()
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <IconCheck />
    </button>
  )
}

export function Check({ on }: { on: boolean }) {
  return (
    <span className={on ? 'check on' : 'check'} aria-hidden>
      <IconCheck />
    </span>
  )
}

// ---- sprites -----------------------------------------------------------------------------

/**
 * Remote pixel art. `src` may list fallbacks, tried in order; a monogram shows when all fail
 * (remote hosts can block hotlinking).
 */
export function Sprite({ src, alt, className }: { src: string | string[] | null; alt: string; className?: string }) {
  const sources = src == null ? [] : Array.isArray(src) ? src : [src]
  const id = sources.join(' ')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setAttempt(0)
  }, [id])
  const current = sources[attempt]
  if (!current) {
    return (
      <span className="mono" aria-hidden>
        {alt.slice(0, 1).toUpperCase()}
      </span>
    )
  }
  return (
    <img
      key={current}
      src={current}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => {
        setAttempt((a) => a + 1)
      }}
    />
  )
}

// ---- dialog ------------------------------------------------------------------------------

export function Dialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** true: 760px; a number: that width in px. */
  wide?: boolean | number
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const t = useT()
  // The native "close" event also fires (asynchronously) when we close it ourselves; only report
  // closes the browser made while we still wanted it open, or it would undo a newer state.
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      className="dialog"
      style={wide ? { width: `min(${wide === true ? 760 : wide}px, calc(100vw - 24px))` } : undefined}
      aria-labelledby={titleId}
      onClose={() => {
        if (openRef.current) onClose()
      }}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      {open && (
        <>
          <div className="dialog-head">
            <div className="grow">
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label={t('common.close')}>
              <IconX />
            </button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  )
}

// ---- toasts ------------------------------------------------------------------------------

type Toast = { id: number; text: string; action?: { label: string; run: () => void } }
const ToastCtx = createContext<(text: string, action?: Toast['action']) => void>(() => {})

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const push = useCallback((text: string, action?: Toast['action']) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t.slice(-2), { id, text, action }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 3500)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            {t.text}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run()
                  setToasts((all) => all.filter((x) => x.id !== t.id))
                }}
              >
                {t.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

export const useToast = () => useContext(ToastCtx)

// ---- menu --------------------------------------------------------------------------------

/** While `open`, a mousedown outside `ref` or Escape calls `close`. */
export function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, close: () => void) {
  const latest = useRef(close)
  latest.current = close
  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) latest.current()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && latest.current()
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, ref])
}

export function Menu({ trigger, children }: { trigger: (toggle: () => void) => ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(open, ref, () => setOpen(false))
  return (
    <div className="menu" ref={ref}>
      {trigger(() => setOpen((o) => !o))}
      {open && (
        <div className="menu-pop" role="menu" onClick={() => setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  )
}

// ---- combobox ----------------------------------------------------------------------------

export function Combobox({
  value,
  onChange,
  options,
  placeholder,
  id,
}: {
  value: string
  onChange: (v: string) => void
  options: string[]
  placeholder?: string
  id?: string
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase()
    const list = q ? options.filter((o) => o.toLowerCase().includes(q)) : options
    return list.slice(0, 50)
  }, [value, options])

  function pick(v: string) {
    onChange(v)
    setOpen(false)
  }

  return (
    <div className="combo">
      <input
        id={id}
        className="input"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (!open || !filtered.length) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((a) => Math.min(filtered.length - 1, a + 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(0, a - 1))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(filtered[active]!)
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {open && filtered.length > 0 && !(filtered.length === 1 && filtered[0] === value) && (
        <ul className="combo-list" id={listId} role="listbox">
          {filtered.map((o, i) => (
            <li
              key={o}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault()
                pick(o)
              }}
              onMouseEnter={() => setActive(i)}
            >
              {o}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---- segmented ---------------------------------------------------------------------------

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode }[]
  label: string
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

