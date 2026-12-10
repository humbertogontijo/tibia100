/**
 * The controls that edit where a character stands on one entry, the same on the category lists'
 * rows (while editing) and in the details dialog's footer: the check (`EntryCheck`), and the rest
 * (`EntryControls`): a quest in progress and its note, an outfit's addons, a
 * monster's step and kills. A bestiary monster's Animus Mastery and Echo Warden are its slot's
 * corner marks (`MonsterBadge`). Every change is an `EntryEdit` (see `applyEdit`).
 */
import { useState } from 'react'
import { monsterEchoPoints } from '@tibia100/shared/completion'
import { isMonsterKind, type AnyEntry, type BestiaryEntry, type EntryKind, type OutfitEntry, type TitleEntry } from '../data/catalog'
import type { Sex } from '../data/characters'
import type { EntryProgress } from '../lib/entryRow'
import type { EntryEdit } from '../lib/entryEdit'
import { completeAddons } from '../lib/insights'
import { useT } from '../i18n'
import { KillsInput } from './KillsInput'
import { BADGE_ANIMUS, BADGE_ECHO, MonsterBadge } from './MonsterBadge'
import { EntryArt, Slot } from './Slot'
import { CheckButton, StepBar } from './ui'

/** What fills an entry's slot: its picture, an outfit with the character's addons (or all of them
 * when it's not theirs, or there's no character). */
export function EntrySlotArt({
  metric,
  entry,
  progress,
  sex,
}: {
  metric: EntryKind
  entry: AnyEntry | TitleEntry
  progress?: Pick<EntryProgress, 'owned' | 'addons'>
  sex: Sex
}) {
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  const addons = outfit ? (progress?.owned ? (progress.addons ?? 0) : completeAddons(outfit)) : undefined
  return <EntryArt metric={metric} entry={entry} sex={sex} addons={addons} />
}

/**
 * A bestiary monster's Animus Mastery (top left) and Echo Warden (top right), pinned to its slot as
 * the Cyclopedia shows them: only once unlocked. With `onEdit` both show, faded when not yet had,
 * and tick on and off. Nothing for entries without them.
 */
export function EntryBadges({
  entry,
  progress,
  onEdit,
}: {
  entry: AnyEntry | TitleEntry
  progress: Pick<EntryProgress, 'animus' | 'echo'>
  onEdit?: (e: EntryEdit) => void
}) {
  const t = useT()
  if (progress.animus == null && progress.echo == null) return null
  const points = monsterEchoPoints(entry as BestiaryEntry)
  const onExtra = onEdit && ((field: 'echo' | 'animus', on: boolean) => onEdit({ kind: 'flag', field, on }))
  return (
    <>
      {progress.animus != null && (
        <MonsterBadge
          field="animus"
          on={progress.animus}
          src={BADGE_ANIMUS}
          // The client's wording; while editing, what ticking it means.
          tip={progress.animus ? t('cat.animusTip') : t('cat.animusTipOff')}
          onExtra={onExtra}
        />
      )}
      {progress.echo != null && (
        <MonsterBadge
          field="echo"
          on={progress.echo}
          src={BADGE_ECHO}
          tip={progress.echo ? t('cat.echoTip', { n: points }) : t('cat.echoTipOff', { n: points })}
          onExtra={onExtra}
        />
      )}
    </>
  )
}

/** The list rows' slot on its own (the details dialog's update): the art and its corner marks. */
export function EntrySlot({
  metric,
  entry,
  progress,
  sex,
  onEdit,
}: {
  metric: EntryKind
  entry: AnyEntry | TitleEntry
  progress: EntryProgress
  sex: Sex
  onEdit?: (e: EntryEdit) => void
}) {
  return (
    <Slot rated={false} size={64} className="slot-big">
      <EntrySlotArt metric={metric} entry={entry} progress={progress} sex={sex} />
      <EntryBadges entry={entry} progress={progress} onEdit={onEdit} />
    </Slot>
  )
}

/** Has it: ticking a monster completes it, unticking takes it off its list. `label`: shown beside
 * the box (the dialog's footer); the rows have the box alone. */
export function EntryCheck({
  name,
  progress,
  onEdit,
  label,
}: {
  name: string
  progress: Pick<EntryProgress, 'owned'>
  onEdit: (e: EntryEdit) => void
  label?: string
}) {
  const t = useT()
  const box = (
    <CheckButton on={progress.owned} label={t('cat.iHave', { name })} onToggle={() => onEdit({ kind: 'has', on: !progress.owned })} />
  )
  if (!label) return box
  return (
    <span className="entry-check">
      {box}
      {label}
    </span>
  )
}

/** Everything else an entry can have edited, for the ones that have it. */
export function EntryControls({
  metric,
  entry,
  progress,
  onEdit,
}: {
  metric: EntryKind
  entry: AnyEntry | TitleEntry
  progress: EntryProgress
  onEdit: (e: EntryEdit) => void
}) {
  const t = useT()
  const monster = isMonsterKind(metric) ? metric : null
  const outfit = metric === 'outfit' ? (entry as OutfitEntry) : null
  // Not had yet: an addon picked adds the outfit with it.
  const addons = progress.owned ? (progress.addons ?? 0) : 0
  // Only one Yalaharian addon can be had: picking one replaces the other.
  const toggleAddon = (bit: number) =>
    onEdit({ kind: 'addons', addons: outfit?.addonRule === 'one' ? (addons & bit ? 0 : bit) : addons ^ bit })
  const flag = (field: 'questActive', on: boolean) => onEdit({ kind: 'flag', field, on })
  return (
    <>
      {progress.active != null && (
        <div className="addon-pips">
          <button type="button" className="pip" aria-pressed={progress.active} onClick={() => flag('questActive', !progress.active)}>
            {t('cat.inProgress')}
          </button>
        </div>
      )}
      {metric === 'quest' && progress.questLog && (
        <QuestNote note={progress.note ?? ''} onNote={(note) => onEdit({ kind: 'note', note })} />
      )}
      {outfit && outfit.addonRule !== 'none' && (
        <div className="addon-pips">
          {[1, 2].map((bit) => (
            <button key={bit} type="button" className="pip" aria-pressed={(addons & bit) > 0} onClick={() => toggleAddon(bit)}>
              {t('cat.addonN', { n: bit })}
            </button>
          ))}
        </div>
      )}
      {monster && (
        <div className="row-steps">
          <StepBar
            metric={monster}
            step={progress.owned ? progress.step : undefined}
            onChange={(step) => onEdit({ kind: 'step', step })}
          />
          <KillsInput kills={progress.kills} left={progress.left} onChange={(kills) => onEdit({ kind: 'kills', kills })} />
        </div>
      )}
    </>
  )
}

/** While editing a quest: its note. */
function QuestNote({ note, onNote }: { note: string; onNote?: (note: string) => void }) {
  const t = useT()
  const [draft, setDraft] = useState(note)
  // A note changed elsewhere (Undo, the details dialog, another tab) replaces the text here, so a
  // later blur doesn't write the old one back.
  const [seen, setSeen] = useState(note)
  if (seen !== note) {
    setSeen(note)
    setDraft(note)
  }
  return (
    <details className="quest-log" onClick={(e) => e.stopPropagation()}>
      <summary className="small">
        {t('quest.noteOnly')}
        {note ? ' · ' + t('quest.hasNote') : ''}
      </summary>
      <textarea
        className="textarea quest-note"
        rows={2}
        value={draft}
        placeholder={t('quest.notePlaceholder')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => draft !== note && onNote?.(draft.trim())}
      />
    </details>
  )
}
