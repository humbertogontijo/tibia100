/**
 * The head of every map tool (bestiary, NPCs, Echo Wardens, exiva), so they all read
 * the same: a title with an optional count, actions and an "i" for the explanation, then one row
 * with the sort and a "Filters" menu of on / off switches (its button counts the ones on). Labels
 * stay short; anything longer goes in `info` or a switch's `hint` (its hover text).
 */
import type { ReactNode } from 'react'
import { InfoTip } from '../InfoTip'
import { IconSliders } from '../icons'
import { Popover } from '../Popover'
import { FilterCheck, SortControl, type Choice } from '../ListControls'
import { useT } from '../../i18n'

export type ToolToggle = { label: string; on: boolean; onChange: (on: boolean) => void; hint?: string }
export type ToolSort<S extends string> = {
  value: S
  options: Choice<S>[]
  onChange: (v: S) => void
  dir?: 'asc' | 'desc'
  onFlip?: () => void
}

export function ToolBar<S extends string>({
  title,
  count,
  actions,
  info,
  sort,
  toggles,
}: {
  title: ReactNode
  /** A short tally beside the title ("12 subareas"). */
  count?: ReactNode
  /** Buttons at the end of the title row (e.g. "Clear"). */
  actions?: ReactNode
  /** The explanation behind the "i". */
  info?: ReactNode
  sort?: ToolSort<S>
  toggles?: ToolToggle[]
}) {
  const t = useT()
  const on = toggles?.filter((x) => x.on).length ?? 0
  return (
    <div className="tool-bar">
      <div className="tool-bar-head">
        <h2 className="tool-bar-title">{title}</h2>
        {count != null && <span className="muted small">{count}</span>}
        <span className="tool-bar-end">
          {actions}
          {info && <InfoTip>{info}</InfoTip>}
        </span>
      </div>
      {(sort || toggles?.length) && (
        <div className="tool-bar-controls">
          {sort && <SortControl value={sort.value} options={sort.options} onChange={sort.onChange} dir={sort.dir} onFlip={sort.onFlip} />}
          {toggles && toggles.length > 0 && (
            <Popover
              className="tool-filters"
              buttonClass={`btn btn-sm tool-filters-btn${on ? ' on' : ''}`}
              label={t('common.filters')}
              button={
                <>
                  <IconSliders />
                  {t('common.filters')}
                  {on > 0 && <span className="tool-filters-n">{on}</span>}
                </>
              }
            >
              {toggles.map((x) => (
                <FilterCheck key={x.label} label={x.label} checked={x.on} onChange={x.onChange} hint={x.hint} />
              ))}
            </Popover>
          )}
        </div>
      )}
    </div>
  )
}
