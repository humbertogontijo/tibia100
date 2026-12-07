/**
 * Moving characters between people: copy a character as a share link, and paste one back in.
 * Used by the character page, the compare page and the account menu in the top bar.
 */
import { useMemo, useState } from 'react'
import { useCatalogState } from '../data/CatalogProvider'
import type { Character } from '../data/characters'
import { parseShared, savedCopyOf, saveShared, shareLink } from '../lib/share'
import { Avatar, characterMeta } from './CharacterBits'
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

/** Share a character as a link: the link to copy, and a note that it is a snapshot. */
export function ShareDialog({ open, onClose, character }: { open: boolean; onClose: () => void; character: Character }) {
  const copy = useCopyCharacter()
  const link = open ? shareLink(character) : ''
  const t = useT()
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('share.shareName', { name: character.name })}
      subtitle={t('share.sub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.close')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void copy(character)}>
            {t('share.copyLink')}
          </button>
        </>
      }
    >
      <textarea
        className="textarea"
        readOnly
        rows={3}
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
      />
      <p className="muted small" style={{ marginTop: 8 }}>
        {t('share.snapshotNote', { name: character.name })}
      </p>
    </Dialog>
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
