import { fmt, useT } from '../i18n'

/** The kill count while editing: typing it sets the step it implies. */
export function KillsInput({ kills, left, onChange }: { kills?: number; left?: number; onChange: (kills: number | null) => void }) {
  const t = useT()
  return (
    <label className="kills-input" onClick={(e) => e.stopPropagation()}>
      <input
        className="input input-sm"
        type="number"
        inputMode="numeric"
        min={0}
        value={kills ?? ''}
        placeholder={t('cat.killsPlaceholder')}
        aria-label={t('cat.killsLabel')}
        onChange={(e) => {
          const v = e.target.value.trim()
          const n = Number(v)
          onChange(v === '' || !Number.isFinite(n) || n < 0 ? null : Math.trunc(n))
        }}
      />
      {left ? <span className="muted small">{t('cat.killsLeft', { n: fmt(left) })}</span> : null}
    </label>
  )
}
