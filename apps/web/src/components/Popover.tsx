/**
 * A button that opens a small panel beside it (the "i" notes, the map tools' filters). Closes on a
 * click outside or Escape.
 */
import { useId, useRef, useState, type ReactNode } from 'react'
import { useDismiss } from './ui'

export function Popover({
  button,
  label,
  className,
  buttonClass,
  role = 'dialog',
  children,
}: {
  /** What the button shows. */
  button: ReactNode
  /** Its accessible name and hover text. */
  label: string
  className?: string
  buttonClass: string
  role?: 'dialog' | 'note'
  /** The panel; a function gets a way to close it (e.g. a "Done" button). */
  children: ReactNode | ((close: () => void) => ReactNode)
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const id = useId()
  useDismiss(open, ref, () => setOpen(false))
  return (
    <span className={`popover${className ? ` ${className}` : ''}`} ref={ref}>
      <button
        type="button"
        className={buttonClass}
        aria-expanded={open}
        aria-controls={id}
        aria-label={label}
        title={label}
        onClick={() => setOpen((o) => !o)}
      >
        {button}
      </button>
      {open && (
        <span className="popover-pop" id={id} role={role}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </span>
      )}
    </span>
  )
}
