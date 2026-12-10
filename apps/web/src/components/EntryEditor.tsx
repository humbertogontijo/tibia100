/**
 * The details dialog's update, in its fixed footer: the same controls as the category lists' rows
 * while editing: the check, the slot with a bestiary monster's corner marks to toggle, and the rest
 * (`EntryControls`), then Cancel / Save. The draft lives in the dialog, so its sheet shows the
 * change as it's made.
 */
import { useCallback } from 'react'
import { isMonsterKind, type AnyEntry, type EntryKind, type TitleEntry } from '../data/catalog'
import { getCharacters, saveCharacter, type Character, type Sex } from '../data/characters'
import type { EntryEdit } from '../lib/entryEdit'
import type { EntryProgress } from '../lib/entryRow'
import { useT } from '../i18n'
import { EntryCheck, EntryControls, EntrySlot } from './EntryControls'
import { useToast } from './ui'

export function EntryUpdateBar({
  kind,
  entry,
  sex,
  progress,
  onEdit,
  changed,
  onSave,
  onCancel,
}: {
  kind: EntryKind
  entry: AnyEntry | TitleEntry
  sex: Sex
  progress: EntryProgress
  onEdit: (e: EntryEdit) => void
  /** The draft differs from the saved character: Save is on. */
  changed: boolean
  onSave: () => void
  onCancel: () => void
}) {
  const t = useT()
  const monster = isMonsterKind(kind)
  return (
    <div className="entry-editor">
      <div className="entry-editor-controls">
        <EntryCheck
          name={entry.name}
          progress={progress}
          onEdit={onEdit}
          label={t(monster ? 'details.unlocked' : 'details.have')}
        />
        <EntrySlot metric={kind} entry={entry} progress={progress} sex={sex} onEdit={onEdit} />
        <EntryControls metric={kind} entry={entry} progress={progress} onEdit={onEdit} />
      </div>
      <div className="entry-editor-actions">
        <button type="button" className="btn" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-primary" disabled={!changed} onClick={onSave}>
          {t('common.save')}
        </button>
      </div>
    </div>
  )
}

/** One of the player's own saved characters (not a shared one, kept read-only): its details can
 * update it. */
export const canUpdate = (c: Character): boolean => c.source.kind !== 'shared' && getCharacters().some((s) => s.id === c.id)

/**
 * Saves a character's update from a details dialog, with Undo (the page has no edit mode there to
 * review it in). `save`: how it's saved (by default, to the stored characters).
 */
export function useSaveCharacter(save: (c: Character) => void = saveCharacter): (prev: Character, next: Character) => void {
  const toast = useToast()
  const t = useT()
  return useCallback(
    (prev, next) => {
      save(next)
      toast(t('details.updated', { name: next.name }), { label: t('view.undo'), run: () => save(prev) })
    },
    [save, toast, t],
  )
}
