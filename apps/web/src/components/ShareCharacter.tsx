/**
 * Moving characters between people: copy a character as a share link, and paste one back in.
 * Used by the character page, the compare page and the account menu in the top bar.
 */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useCatalogState } from '../data/CatalogProvider'
import type { Character } from '../data/characters'
import { auctionPath } from '../data/lookup'
import { parseShared, savedCopyOf, saveShared, shareLink } from '../lib/share'
import { appUrl } from '../lib/paths'
import { Avatar, characterMeta } from './CharacterBits'
import { Dialog, useToast } from './ui'
import { useT } from '../i18n'

/**
 * Share a character as a link. A saved character travels inside the link (a snapshot of it); one
 * looked up on the Char Bazaar is just a link to its auction, which anyone can open and which never
 * goes stale.
 */
export function ShareDialog({
  open,
  onClose,
  character,
  auctionId,
}: {
  open: boolean
  onClose: () => void
  character: Character
  /** Set when the character is an (unsaved) Char Bazaar auction. */
  auctionId?: number
}) {
  const toast = useToast()
  const t = useT()
  const link = !open ? '' : auctionId ? appUrl(auctionPath(auctionId).slice(1)) : shareLink(character)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      toast(t('share.copied', { name: character.name }))
    } catch {
      toast(t('share.copyFailed'))
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t('share.shareName', { name: character.name })}
      subtitle={auctionId ? t('share.subAuction', { name: character.name }) : t('share.sub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.close')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void copy()}>
            {t('share.copyLink')}
          </button>
        </>
      }
    >
      <textarea
        className="textarea"
        readOnly
        rows={auctionId ? 1 : 3}
        value={link}
        onFocus={(e) => e.currentTarget.select()}
        style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
      />
      {!auctionId && (
        <p className="muted small" style={{ marginTop: 8 }}>
          {t('share.snapshotNote', { name: character.name })}
        </p>
      )}
    </Dialog>
  )
}

/** The auction id in a shared Char Bazaar link (`…/snapshot/auction#<id>`), if that's what was pasted. */
function auctionInLink(text: string): number | null {
  const m = /\/snapshot\/auction#(\d+)$/.exec(text.trim())
  const id = m ? Number(m[1]) : NaN
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Paste a share link (or its code) to add someone's character to your list. Calls `onAdded` with
 * the saved character; an earlier copy of the same character is replaced, not duplicated. A shared
 * Char Bazaar auction link isn't saved: it goes to `onAuction` when given, else opens the auction.
 */
export function PasteCharacterDialog({
  open,
  onClose,
  onAdded,
  onAuction,
}: {
  open: boolean
  onClose: () => void
  onAdded?: (c: Character) => void
  onAuction?: (auctionId: number) => void
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const { catalog } = useCatalogState()
  const [text, setText] = useState('')
  const auction = auctionInLink(text)
  const parsed = useMemo(() => (auctionInLink(text) ? null : parseShared(text)), [text])
  const existing = parsed ? savedCopyOf(parsed) : undefined
  const t = useT()

  function close() {
    setText('')
    onClose()
  }

  function add() {
    if (auction) {
      setText('')
      onClose()
      if (onAuction) onAuction(auction)
      else navigate(auctionPath(auction))
      return
    }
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
          <button type="button" className="btn btn-primary" disabled={!parsed && !auction} onClick={add}>
            {auction
              ? onAuction
                ? t('share.useAuction')
                : t('share.openAuction')
              : existing
                ? t('share.updateCopy')
                : t('acct.addCharacter')}
          </button>
        </>
      }
    >
      <textarea
        className="textarea"
        rows={3}
        autoFocus
        placeholder="https://…/snapshot/…"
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
      {auction ? (
        <p className="small" style={{ marginTop: 8 }}>
          {t('share.auctionLink', { id: String(auction) })}
        </p>
      ) : parsed ? (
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
