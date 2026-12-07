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
import { t, useT } from '../i18n'

/** Copy a character's share link to the clipboard, with a toast either way. */
export function useCopyCharacter(): (c: Character) => Promise<void> {
  const toast = useToast()
  return async (c) => {
    try {
      await navigator.clipboard.writeText(shareLink(c))
      toast(t('share.copied', { name: c.name }))
    } catch {
      toast(t('share.copyFailed'))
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
  const t = useT()
  function close() {
    setPickedId(null)
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      title={character ? t('share.shareName', { name: character.name }) : t('share.shareA')}
      subtitle={t('share.sub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.close')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!picked} onClick={() => picked && void copy(picked)}>
            {t('share.copyLink')}
          </button>
        </>
      }
    >
      {!character && (
        <label className="field" style={{ marginBottom: 12 }}>
          <span className="field-label">{t('share.character')}</span>
          <select className="select" value={picked?.id ?? ''} onChange={(e) => setPickedId(e.target.value)}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.source.kind === 'shared' ? ` ${t('share.sharedParen')}` : ''}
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
          {t('share.snapshotNote', { name: picked.name })}
        </p>
      )}
    </Dialog>
  )
}

/** A "Share" button: opens the share dialog, where the person picks which character to share. */
export function ShareCharacterButton({ characters, className = 'btn' }: { characters: Character[]; className?: string }) {
  const [open, setOpen] = useState(false)
  const t = useT()
  return (
    <>
      <button type="button" className={className} disabled={!characters.length} onClick={() => setOpen(true)}>
        <IconShare /> {t('share.share')}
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
  const t = useT()

  function close() {
    setText('')
    onClose()
  }

  function add() {
    if (!parsed) return
    const { character, updated } = saveShared(parsed)
    toast(updated ? t('share.updated', { name: character.name }) : t('share.added', { name: character.name }))
    setText('')
    onAdded?.(character)
    onClose()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('share.pasteTitle')}
      subtitle={t('share.pasteSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!parsed} onClick={add}>
            {existing ? t('share.updateCopy') : t('acct.addCharacter')}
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
            <div className="muted small">{characterMeta(parsed).join(' · ') || t('share.noDetails')}</div>
          </div>
        </div>
      ) : (
        text.trim() && (
          <p className="small" style={{ marginTop: 8, color: 'var(--danger)' }}>
            {t('share.invalid')}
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
  label,
}: {
  onAdded?: (c: Character) => void
  className?: string
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const t = useT()
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <IconPaste /> {label ?? t('share.pasteCharacter')}
      </button>
      <PasteCharacterDialog open={open} onClose={() => setOpen(false)} onAdded={onAdded} />
    </>
  )
}
