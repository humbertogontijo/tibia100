/**
 * The head of every map tool (bestiary, NPCs, Echo Wardens, exiva), so they all read
 * the same: a title with an optional count, actions and an "i" for the explanation, then one row
 * with the sort and the Filters panel (the same button and chips as every list's `ListBar`). Labels
 * stay short; anything longer goes in `info` or a switch's `hint` (its hover text).
 */
import type { ReactNode } from 'react'
import { InfoTip } from '../InfoTip'
import { ActiveFilters, FilterCheck, FiltersButton, SortControl } from '../ListControls'
import type { ListView } from '../useListView'

/** A display switch of the map's own (e.g. creature looks): it sits in the Filters panel, but isn't a filter. */
export type ToolToggle = { label: string; on: boolean; onChange: (on: boolean) => void; hint?: string }

export function ToolBar<T, S extends string>({
  title,
  count,
  actions,
  info,
  list,
  display,
}: {
  title: ReactNode
  /** A short tally beside the title ("12 subareas"). */
  count?: ReactNode
  /** Buttons at the end of the title row (e.g. "Clear"). */
  actions?: ReactNode
  /** The explanation behind the "i". */
  info?: ReactNode
  /** The list's sort and filters (see `useListView`); its search is the tool's own box. */
  list?: ListView<T, S>
  display?: ToolToggle
}) {
  const panel = list?.filters.some((f) => f.def.kind !== 'show') || display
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
      {list && (
        <div className="tool-bar-controls">
          <SortControl {...list.sort} />
          {panel && (
            <FiltersButton
              list={list}
              small
              settings={display && <FilterCheck label={display.label} checked={display.on} onChange={display.onChange} hint={display.hint} />}
            />
          )}
        </div>
      )}
      {list?.active && <ActiveFilters list={list} />}
    </div>
  )
}
