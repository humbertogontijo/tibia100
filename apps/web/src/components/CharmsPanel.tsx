/**
 * Charm planner, on the bestiary tab: charm points and Minor Charm Echoes earned, spent and left
 * (see `lib/charms.ts`), and each charm's stage with what its next stage costs. While editing, the
 * stage pips set a charm's stage, and promotion / Charm Expansion tick on and off.
 */
import { useMemo } from 'react'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'
import { charmBudget, STAGES, type Pool } from '../lib/charms'

const ROMAN = ['', 'I', 'II', 'III']

export function CharmsPanel({
  catalog,
  character,
  editable,
  onChange,
}: {
  catalog: Catalog
  character: Character
  editable: boolean
  onChange?: (next: Character) => void
}) {
  const t = useT()
  const budget = useMemo(() => charmBudget(catalog, character), [catalog, character])
  if (!catalog.charm.length) return null

  function setStage(key: string, stage: number) {
    if (!onChange) return
    const charms = { ...character.charms }
    if (stage <= 0) delete charms[key]
    else charms[key] = stage
    onChange({ ...character, charms })
  }
  function setFlag(field: 'promoted' | 'charmExpansion', on: boolean) {
    if (!onChange) return
    const next = { ...character }
    if (on) next[field] = true
    else delete next[field]
    onChange(next)
  }

  const shown = editable ? budget.charms : budget.charms.filter((r) => r.stage > 0)
  return (
    <div className="card card-pad charms-panel">
      <h3 className="extras-title">{t('charms.title')}</h3>
      <div className="charm-pools">
        <PoolCard label={t('charms.points')} pool={budget.points} />
        <PoolCard label={t('charms.echoes')} pool={budget.echoes} />
      </div>
      {budget.points.available < 0 && <p className="small charm-warn">{t('charms.overPoints', { n: -budget.points.available })}</p>}
      {budget.echoes.available < 0 && <p className="small charm-warn">{t('charms.overEchoes', { n: -budget.echoes.available })}</p>}

      {editable ? (
        <div className="chips charm-flags">
          <button type="button" className="chip" aria-pressed={!!character.promoted} onClick={() => setFlag('promoted', !character.promoted)}>
            {t('charms.promoted')}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={!!character.charmExpansion}
            onClick={() => setFlag('charmExpansion', !character.charmExpansion)}
          >
            {t('charms.expansion')}
          </button>
        </div>
      ) : (
        <p className="muted small">
          {[character.promoted ? t('charms.promoted') : null, character.charmExpansion ? t('charms.expansion') : null]
            .filter(Boolean)
            .join(' · ') || null}
        </p>
      )}
      {!editable && !shown.length && <p className="muted small">{t('charms.none')}</p>}

      {(['Major', 'Minor'] as const).map((type) => {
        const rows = shown.filter((r) => r.charm.type === type)
        if (!rows.length) return null
        return (
          <div key={type} className="charm-group">
            <div className="muted small charm-group-head">
              {t(type === 'Major' ? 'extras.major' : 'extras.minor')} ·{' '}
              {t(type === 'Major' ? 'charms.paidPoints' : 'charms.paidEchoes')}
            </div>
            <ul className="charm-list">
              {rows.map(({ charm, stage, next, affordable }) => (
                <li key={charm.key} className={stage ? 'charm-row on' : 'charm-row'}>
                  <span className="grow charm-name">
                    {charm.name}
                    {stage > 0 && <span className="muted"> {ROMAN[stage]}</span>}
                  </span>
                  <span className={`step-bar${stage === STAGES ? ' done' : ''}${editable ? ' editable' : ''}`}>
                    <span className="segs">
                      {Array.from({ length: STAGES }, (_, i) => i + 1).map((s) =>
                        editable ? (
                          <button
                            key={s}
                            type="button"
                            className={`seg-step${stage >= s ? ' on' : ''}`}
                            aria-pressed={stage >= s}
                            aria-label={`${charm.name} ${ROMAN[s]}`}
                            title={`${ROMAN[s]} · ${charm.costs[s - 1] ?? 0}`}
                            onClick={() => setStage(charm.key, stage === s ? s - 1 : s)}
                          />
                        ) : (
                          <span key={s} className={`seg-step${stage >= s ? ' on' : ''}`} />
                        ),
                      )}
                    </span>
                  </span>
                  <span className={`small charm-next${affordable ? ' ok' : ''}`}>
                    {next == null ? t('charms.maxed') : t('charms.next', { n: next.toLocaleString() })}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )
      })}
    </div>
  )
}

function PoolCard({ label, pool }: { label: string; pool: Pool }) {
  const t = useT()
  const pct = pool.max ? Math.min(100, (pool.spent / pool.max) * 100) : 0
  return (
    <div className="charm-pool">
      <div className="muted small">{label}</div>
      <div className={pool.available < 0 ? 'charm-avail neg' : 'charm-avail'}>{pool.available.toLocaleString()}</div>
      <div className="small muted">
        {t('charms.earnedSpent', { earned: pool.earned.toLocaleString(), spent: pool.spent.toLocaleString() })}
      </div>
      <div className="charm-meter" title={t('charms.spentOfMax', { n: pool.spent.toLocaleString(), max: pool.max.toLocaleString() })}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
