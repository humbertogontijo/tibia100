/**
 * Moving characters between people and tools: export a character as a link or a file (ours or
 * Tibia Draptor's), and import any of those back. Both dialogs share one picker: Link or File, and
 * for a file its format (Tibia100 by default, or Tibia Draptor). Used by the account page, the
 * character page, the compare page and the account menu in the top bar. The formats live in
 * `lib/transfer.ts`.
 */
import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useOpenCharacter } from './OpenCharacter'
import { useCatalogState } from '../data/CatalogProvider'
import type { Character } from '../data/characters'
import { auctionPath } from '../data/lookup'
import { appUrl } from '../lib/paths'
import {
  exportAs,
  existingFor,
  readTransfer,
  saveTransfer,
  shareOrSaveFile,
  type FileFormat,
  type TransferFormat,
} from '../lib/transfer'
import { Avatar, characterMeta } from './CharacterBits'
import { Dialog, Segmented, useToast } from './ui'
import { useT } from '../i18n'

type Medium = 'link' | 'file'

const canShareFiles = () => {
  try {
    return typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] })
  } catch {
    return false
  }
}

/** Link or File, and for a file its format. The same in both dialogs. */
function TransferPicker({
  medium,
  onMedium,
  format,
  onFormat,
}: {
  medium: Medium
  onMedium: (m: Medium) => void
  format: FileFormat
  onFormat: (f: FileFormat) => void
}) {
  const t = useT()
  return (
    <div className="transfer-picker">
      <Segmented
        label={t('share.mediumLabel')}
        value={medium}
        onChange={onMedium}
        options={[
          { value: 'link', label: t('share.fmtLink') },
          { value: 'file', label: t('share.medFile') },
        ]}
      />
      {medium === 'file' && (
        <label className="transfer-format">
          <span className="muted small">{t('share.formatLabel')}</span>
          <select className="select" value={format} onChange={(e) => onFormat(e.target.value as FileFormat)}>
            <option value="file">{t('share.optTibia100')}</option>
            <option value="draptor">{t('share.optDraptor')}</option>
          </select>
        </label>
      )}
    </div>
  )
}

/**
 * Export a character. As a link, a saved character travels inside it (a snapshot); one looked up on
 * the Char Bazaar is just a link to its auction, which never goes stale. As a file, ours keeps
 * everything; Draptor's is for importing there. Given `characters` instead of `character`, the
 * dialog lets the viewer pick which one.
 */
export function ExportCharacterDialog({
  open,
  onClose,
  character: given,
  characters,
  auctionId,
}: {
  open: boolean
  onClose: () => void
  character?: Character
  /** Characters to pick from, when no single `character` is given. */
  characters?: Character[]
  /** Set when the character is an (unsaved) Char Bazaar auction. */
  auctionId?: number
}) {
  const toast = useToast()
  const t = useT()
  const { catalog } = useCatalogState()
  const [medium, setMedium] = useState<Medium>('link')
  const [fileFormat, setFileFormat] = useState<FileFormat>('file')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const character = given ?? characters?.find((c) => c.id === pickedId) ?? characters?.[0]
  const format: TransferFormat = medium === 'link' ? 'link' : fileFormat

  const out = useMemo(() => {
    if (!open || !character) return { text: '' }
    if (format === 'link' && auctionId) return { text: appUrl(auctionPath(auctionId).slice(1)) }
    return exportAs(character, format, catalog)
  }, [open, format, auctionId, character, catalog])

  if (!character) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(out.text)
      toast(format === 'link' ? t('share.copied', { name: character.name }) : t('share.textCopied', { name: character.name }))
    } catch {
      toast(t('share.copyFailed'))
    }
  }
  const save = async () => {
    if (!out.fileName) return
    if ((await shareOrSaveFile(out.text, out.fileName)) === 'saved') toast(t('share.fileSaved', { file: out.fileName }))
  }

  const note =
    format === 'link'
      ? auctionId
        ? null
        : t('share.snapshotNote', { name: character.name })
      : format === 'file'
        ? t('share.fileNote', { name: character.name })
        : t('share.draptorNote')

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={given ? t('share.exportName', { name: character.name }) : t('share.exportTitle')}
      subtitle={format === 'link' && auctionId ? t('share.subAuction', { name: character.name }) : t('share.sub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.close')}
          </button>
          {format === 'link' ? (
            <button type="button" className="btn btn-primary" onClick={() => void copy()}>
              {t('share.copyLink')}
            </button>
          ) : (
            <>
              <button type="button" className="btn" onClick={() => void copy()}>
                {t('share.copyText')}
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void save()}>
                {canShareFiles() ? t('share.shareFile') : t('share.saveFile')}
              </button>
            </>
          )}
        </>
      }
    >
      {!given && characters && characters.length > 1 && (
        <label className="field" style={{ marginBottom: 12 }}>
          <span className="muted small">{t('share.character')}</span>
          <select className="select" value={character.id} onChange={(e) => setPickedId(e.target.value)}>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <TransferPicker medium={medium} onMedium={setMedium} format={fileFormat} onFormat={setFileFormat} />
      <textarea
        className="textarea"
        readOnly
        rows={format === 'link' ? (auctionId ? 1 : 3) : 6}
        value={out.text}
        onFocus={(e) => e.currentTarget.select()}
        style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
      />
      {note && (
        <p className="muted small" style={{ marginTop: 8 }}>
          {note}
        </p>
      )}
    </Dialog>
  )
}

/**
 * Import a character: paste a link, or pick / drop a file read in the chosen format. Calls
 * `onAdded` with the saved character. A shared Char Bazaar auction link isn't saved: it goes to
 * `onAuction` when given, else opens the auction.
 */
export function ImportCharacterDialog({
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
  const openCharacter = useOpenCharacter()
  const { catalog } = useCatalogState()
  const t = useT()
  const fileRef = useRef<HTMLInputElement>(null)
  const [medium, setMedium] = useState<Medium>('link')
  const [fileFormat, setFileFormat] = useState<FileFormat>('file')
  const [text, setText] = useState('')
  /** A picked or dropped file. */
  const [picked, setPicked] = useState<{ name: string; text: string } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const read = useMemo(() => {
    if (medium === 'file') return picked ? readTransfer(picked.text, catalog, picked.name, fileFormat) : null
    return readTransfer(text, catalog)
  }, [medium, picked, fileFormat, text, catalog])
  const draptorName = read?.kind === 'draptor' ? (nameDraft ?? read.name ?? '') : ''
  const existing = read ? existingFor(read, draptorName) : undefined
  const preview = read?.kind === 'link' || read?.kind === 'file' ? read.character : null

  function reset() {
    setText('')
    setPicked(null)
    setNameDraft(null)
    setBusy(false)
    setDragging(false)
  }
  function close() {
    reset()
    onClose()
  }
  async function pick(file: File | undefined) {
    if (!file) return
    setMedium('file')
    setPicked({ name: file.name, text: await file.text() })
    setNameDraft(null)
  }

  const ready =
    !!read &&
    read.kind !== 'needsCatalog' &&
    read.kind !== 'wrongFormat' &&
    (read.kind !== 'draptor' || draptorName.trim() !== '') &&
    !busy

  async function add() {
    if (!ready) return
    if (read.kind === 'auction') {
      close()
      if (onAuction) onAuction(read.auctionId)
      else navigate(auctionPath(read.auctionId))
      return
    }
    setBusy(true)
    try {
      const { character, updated } = await saveTransfer(read, catalog, draptorName || undefined)
      toast(updated ? t('share.updated', { name: character.name }) : t('share.added', { name: character.name }))
      close()
      if (onAdded) onAdded(character)
      else openCharacter(character.id)
    } catch {
      setBusy(false)
      toast(t('share.invalid'))
    }
  }

  const source = medium === 'file' ? (picked?.text ?? '') : text
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t('share.importTitle')}
      subtitle={t('share.importSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void add()}>
            {read?.kind === 'auction'
              ? onAuction
                ? t('share.useAuction')
                : t('share.openAuction')
              : existing
                ? t('share.updateCopy')
                : t('share.import')}
          </button>
        </>
      }
    >
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void pick(e.dataTransfer.files[0])
        }}
      >
        <TransferPicker medium={medium} onMedium={setMedium} format={fileFormat} onFormat={setFileFormat} />
        {medium === 'link' ? (
          <textarea
            className="textarea"
            rows={3}
            autoFocus
            placeholder={t('share.importPlaceholder')}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setNameDraft(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !text.trim().startsWith('{')) {
                e.preventDefault()
                void add()
              }
            }}
            style={{ fontFamily: 'var(--mono)', fontSize: 12 }}
          />
        ) : (
          <div className={`transfer-drop${dragging ? ' is-dragging' : ''}`}>
            {picked ? (
              <code className="grow small" style={{ overflowWrap: 'anywhere' }}>
                {picked.name}
              </code>
            ) : (
              <span className="muted small grow">{t('share.dropFile')}</span>
            )}
            <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()}>
              {picked ? t('share.changeFile') : t('share.chooseFile')}
            </button>
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            void pick(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>

      {medium === 'file' && !picked && (
        <p className="muted small" style={{ marginTop: 8 }}>
          {fileFormat === 'file' ? t('share.importFileNote') : t('share.importDraptorNote')}
        </p>
      )}
      {read?.kind === 'auction' ? (
        <p className="small" style={{ marginTop: 8 }}>
          {t('share.auctionLink', { id: String(read.auctionId) })}
        </p>
      ) : preview ? (
        <div className="row gap-12" style={{ marginTop: 12 }}>
          <Avatar catalog={catalog} character={preview} />
          <div className="grow">
            <b>{preview.name}</b>
            <div className="muted small">
              {[read?.kind === 'file' ? t('share.fmtFile') : t('share.fmtLink'), ...characterMeta(preview)].join(' · ')}
            </div>
          </div>
        </div>
      ) : read?.kind === 'draptor' ? (
        <div style={{ marginTop: 12 }}>
          <label className="small">
            {t('share.draptorName')}
            <input
              className="input"
              value={draptorName}
              placeholder={t('share.draptorNameHint')}
              onChange={(e) => setNameDraft(e.target.value)}
            />
          </label>
          <p className="muted small" style={{ marginTop: 8 }}>
            {[
              t('share.fmtDraptor'),
              t('share.draptorFound', { n: read.read.matched }),
              read.read.unmatched.length ? t('layout.draptorUnmatched', { n: read.read.unmatched.length }) : '',
              draptorName.trim()
                ? existing
                  ? t('share.mergeInto', { name: existing.name })
                  : t('share.newCharacter', { name: draptorName.trim() })
                : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      ) : read?.kind === 'wrongFormat' ? (
        <div className="row gap-8 wrap" style={{ marginTop: 8, alignItems: 'center' }}>
          <span className="small" style={{ color: 'var(--danger)' }}>
            {t('share.wrongFormat')}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => setFileFormat(read.detected)}>
            {t('share.readAsDraptor')}
          </button>
        </div>
      ) : read?.kind === 'needsCatalog' ? (
        <p className="small" style={{ marginTop: 8 }}>
          {t('layout.draptorNoCatalog')}
        </p>
      ) : (
        source.trim() && (
          <p className="small" style={{ marginTop: 8, color: 'var(--danger)' }}>
            {t('share.invalid')}
          </p>
        )
      )}
    </Dialog>
  )
}
