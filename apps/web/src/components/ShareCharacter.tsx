/**
 * Moving characters between people: copy a character as a share link, and paste one back in.
 * Used by the character page, the compare page and the character switcher in the top bar.
 */
import { useMemo, useState } from 'react'
import { useCatalogState } from '../data/CatalogProvider'
import type { Character } from '../data/characters'
import { parseShared, savedCopyOf, saveShared, shareLink } from '../lib/share'
import { Avatar, characterMeta } from './CharacterBits'
import { IconPaste, IconShare } from './icons'
import { Dialog, useToast } from './ui'

/** Copy a character's share link to the clipboard, with a toast either way. */
export function useCopyCharacter(): (c: Character) => Promise<void> {
  const toast = useToast()
  return async (c) => {
    try {
      await navigator.clipboard.writeText(shareLink(c))
      toast(`${c.name} copied. Paste it on tibia100 to compare.`)
    } catch {
      toast('Copy failed. Open the character and use Share instead.')
    }
  }
}

/**
 * Share a character as a link. Pass `character` to share that one, or `choices` to let the person
 * pick which character to share (their own first) inside the dialog.
 */
export function ShareDialog({
  open,
  onClose,
  character,
  choices,
}: {
  open: boolean
  onClose: () => void
  character?: Character
  choices?: Character[]
}) {
  const copy = useCopyCharacter()
  const options = useMemo(
    () => [...(choices ?? [])].sort((x, y) => Number(x.source.kind === 'shared') - Number(y.source.kind === 'shared')),
    [choices],
  )
  const [pickedId, setPickedId] = useState<string | null>(null)
  const picked = character ?? options.find((c) => c.id === pickedId) ?? options[0]
  const link = open && picked ? shareLink(picked) : ''
  function close() {
    setPickedId(null)
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      title={character ? `Share ${character.name}` : 'Share a character'}
      subtitle="Anyone with this link can view the character and compare it with theirs. They can open the link, or paste it on the Compare page. The data is inside the link itself, so nothing is uploaded."
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Close
          </button>
          <button type="button" className="btn btn-primary" disabled={!picked} onClick={() => picked && void copy(picked)}>
            Copy link
          </button>
        </>
      }
    >
      {!character && (
        <label className="field" style={{ marginBottom: 12 }}>
          <span className="field-label">Character</span>
          <select className="select" value={picked?.id ?? ''} onChange={(e) => setPickedId(e.target.value)}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.source.kind === 'shared' ? ' (shared)' : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      <textarea
        className="textarea"
        readOnly
        rows={3}
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
      />
      {picked && (
        <p className="muted small" style={{ marginTop: 8 }}>
          The link is a snapshot. If you update {picked.name}, share a new link.
        </p>
      )}
    </Dialog>
  )
}

/** A "Share" button: opens the share dialog, where the person picks which character to share. */
export function ShareCharacterButton({ characters, className = 'btn' }: { characters: Character[]; className?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} disabled={!characters.length} onClick={() => setOpen(true)}>
        <IconShare /> Share
      </button>
      <ShareDialog open={open} onClose={() => setOpen(false)} choices={characters} />
    </>
  )
}

/**
 * Paste a share link (or its code) to add someone's character to your list. Calls `onAdded` with
 * the saved character; an earlier copy of the same character is replaced, not duplicated.
 */
export function PasteCharacterDialog({
  open,
  onClose,
  onAdded,
}: {
  open: boolean
  onClose: () => void
  onAdded?: (c: Character) => void
}) {
  const toast = useToast()
  const { catalog } = useCatalogState()
  const [text, setText] = useState('')
  const parsed = useMemo(() => parseShared(text), [text])
  const existing = parsed ? savedCopyOf(parsed) : undefined

  function close() {
    setText('')
    onClose()
  }

  function add() {
    if (!parsed) return
    const { character, updated } = saveShared(parsed)
    toast(updated ? `${character.name} updated` : `${character.name} added to your list`)
    setText('')
    onAdded?.(character)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Paste a character"
      subtitle="Paste a share link someone sent you. Their character is saved in this browser as read-only, so you can compare it with yours."
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!parsed} onClick={add}>
            {existing ? 'Update saved copy' : 'Add character'}
          </button>
        </>
      }
    >
      <textarea
        className="textarea"
        rows={3}
        autoFocus
        placeholder="https://…/s#…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            add()
          }
        }}
        style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
      />
      {parsed ? (
        <div className="row gap-12" style={{ marginTop: 12 }}>
          <Avatar catalog={catalog} character={parsed} />
          <div className="grow">
            <b>{parsed.name}</b>
            <div className="muted small">{characterMeta(parsed).join(' · ') || 'No details'}</div>
          </div>
        </div>
      ) : (
        text.trim() && (
          <p className="small" style={{ marginTop: 8, color: 'var(--danger)' }}>
            That isn't a tibia100 share link. It may have been cut off when it was copied.
          </p>
        )
      )}
    </Dialog>
  )
}

/** A small "Paste" button that opens the paste dialog. */
export function PasteCharacterButton({
  onAdded,
  className = 'btn',
  label = 'Paste character',
}: {
  onAdded?: (c: Character) => void
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <IconPaste /> {label}
      </button>
      <PasteCharacterDialog open={open} onClose={() => setOpen(false)} onAdded={onAdded} />
    </>
  )
}
