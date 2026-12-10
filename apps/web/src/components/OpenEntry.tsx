/**
 * Opening an entry's details from anywhere under a page: the context (`EntryDetailsProvider`,
 * `useOpenEntry`) and the small pieces that use it (`EntryInfoButton`, `openRowProps`). The dialog
 * itself is `EntryDetailsDialog`.
 */
import { createContext, useContext, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { AnyEntry, Catalog, EntryKind } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'
import { EntryDetailsDialog, type DetailsEntry } from './EntryDetails'
import { canUpdate, useSaveCharacter } from './EntryEditor'
import { IconInfo } from './icons'

/** Something to open in the details dialog: a catalog entry by list and key, or a title. */
export type EntryTarget = { metric: EntryKind; key: string }

/** The entry a target names, if the catalog has it. */
function entryOf(catalog: Catalog, target: EntryTarget): DetailsEntry | null {
  if (target.metric === 'title') return catalog.titleIndex.get(target.key) ?? null
  return (catalog.index[target.metric] as Map<string, AnyEntry>).get(target.key) ?? null
}

const OpenEntry = createContext<((t: EntryTarget) => void) | null>(null)

/** Opens an entry's details, when the page has an `EntryDetailsProvider` (null otherwise). */
export const useOpenEntry = () => useContext(OpenEntry)

/**
 * Lets anything under it (plan rows, title lists, showcase badges) open the details dialog, the same
 * one the category lists use, with the character's ownership when there is one. The layout has one
 * for the whole site (the active character); a page with its own character (or two) has its own.
 */
export function EntryDetailsProvider({
  catalog,
  character,
  compare,
  onUpdate,
  children,
}: {
  /** Null while it loads: nothing opens until then. */
  catalog: Catalog | null
  character?: Character
  /** Two characters side by side: the dialog says which of them has it. */
  compare?: Character[]
  /** Saves `character` updated from the dialog. By default one of the player's own saved characters
   * is saved at once (with Undo); null: no update button. */
  onUpdate?: ((next: Character) => void) | null
  children: ReactNode
}) {
  const [target, setTarget] = useState<EntryTarget | null>(null)
  const save = useSaveCharacter()
  const update =
    onUpdate !== undefined
      ? (onUpdate ?? undefined)
      : character && canUpdate(character)
        ? (next: Character) => save(character, next)
        : undefined
  return (
    <OpenEntry.Provider value={setTarget}>
      {children}
      {catalog && target && (
        <EntryDetailsDialog
          key={`${target.metric}:${target.key}`}
          catalog={catalog}
          metric={target.metric}
          entry={entryOf(catalog, target)}
          onClose={() => setTarget(null)}
          character={character}
          compare={compare}
          world={character?.world}
          onUpdate={update}
        />
      )}
    </OpenEntry.Provider>
  )
}

/**
 * A small "details" button for a row whose own click does something else (the map's lists pick on
 * the map): opens the entry's details. Nothing outside an `EntryDetailsProvider`.
 */
export function EntryInfoButton({ target, name }: { target: EntryTarget; name: string }) {
  const open = useOpenEntry()
  const t = useT()
  if (!open) return null
  return (
    <button
      type="button"
      className="btn btn-ghost btn-icon btn-sm row-info"
      aria-label={t('details.openFor', { name })}
      title={t('details.open')}
      onClick={() => open(target)}
    >
      <IconInfo />
    </button>
  )
}

/**
 * Props that make a list row open details on click or Enter, leaving its own buttons, checkboxes
 * and links alone. Nothing when `open` is null.
 */
export function openRowProps(open: (() => void) | null) {
  if (!open) return {}
  const inner = (e: MouseEvent | KeyboardEvent) =>
    (e.target as HTMLElement).closest('button, input, a, label, summary') != null && e.target !== e.currentTarget
  return {
    role: 'button',
    tabIndex: 0,
    'data-openable': '',
    onClick: (e: MouseEvent) => {
      if (!inner(e)) open()
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
      e.preventDefault()
      open()
    },
  }
}
