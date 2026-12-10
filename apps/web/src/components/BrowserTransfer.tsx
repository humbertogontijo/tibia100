/**
 * The account export and import (`lib/browserTransfer.ts`): characters, Tibia Observer and every
 * account setting, encrypted so only the browser whose pairing key was entered can open the file.
 */
import { useEffect, useRef, useState } from 'react'
import { exportSettings } from '../data/accountSettings'
import { useCatalogState } from '../data/CatalogProvider'
import {
  BrowserTransferError,
  exportBrowserTransfer,
  getBrowserPairingKey,
  importBrowserTransfer,
} from '../lib/browserTransfer'
import { shareOrSaveFile } from '../lib/transfer'
import { Dialog, useToast } from './ui'
import { useT } from '../i18n'

function errorMessage(err: unknown, t: ReturnType<typeof useT>): string {
  if (err instanceof BrowserTransferError) {
    if (err.code === 'invalidKey') return t('browserTransfer.errInvalidKey')
    if (err.code === 'invalidFile') return t('browserTransfer.errInvalidFile')
    if (err.code === 'wrongBrowser') return t('browserTransfer.errWrongBrowser')
    if (err.code === 'unsupported') return t('browserTransfer.errUnsupported')
  }
  return err instanceof Error ? err.message : String(err)
}

export function SendBrowserDialog({
  open,
  onClose,
  characterCount,
  hasObserver,
}: {
  open: boolean
  onClose: () => void
  characterCount: number
  hasObserver: boolean
}) {
  const t = useT()
  const toast = useToast()
  const { catalog } = useCatalogState()
  const [targetKey, setTargetKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resetAndClose = () => {
    setTargetKey('')
    setError(null)
    setBusy(false)
    onClose()
  }

  const run = async (mode: 'file' | 'copy') => {
    setBusy(true)
    setError(null)
    try {
      const out = await exportBrowserTransfer(targetKey, catalog)
      if (mode === 'copy') {
        await navigator.clipboard.writeText(out.text)
        toast(t('browserTransfer.copied'))
      } else {
        const res = await shareOrSaveFile(out.text, out.fileName)
        if (res === 'saved') toast(t('share.fileSaved', { file: out.fileName }))
      }
      resetAndClose()
    } catch (err) {
      setError(errorMessage(err, t))
      setBusy(false)
    }
  }

  const settings = open ? Object.keys(exportSettings()).length : 0
  const includes = [
    characterCount > 0 ? t('browserTransfer.countChars', { n: characterCount }) : null,
    hasObserver ? t('browserTransfer.countObserver') : null,
    settings > 0 ? t('browserTransfer.countSettings') : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <Dialog
      open={open}
      onClose={resetAndClose}
      title={t('browserTransfer.sendTitle')}
      subtitle={t('browserTransfer.sendSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={resetAndClose} disabled={busy}>
            {t('common.close')}
          </button>
          <button type="button" className="btn" onClick={() => void run('copy')} disabled={busy || !targetKey.trim()}>
            {t('browserTransfer.copyEncrypted')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void run('file')}
            disabled={busy || !targetKey.trim()}
          >
            {t('browserTransfer.downloadEncrypted')}
          </button>
        </>
      }
    >
      <div className="stack gap-12">
        <label className="stack gap-6">
          <span className="label">{t('browserTransfer.targetKeyLabel')}</span>
          <input
            type="text"
            className="input mono"
            placeholder="T100-KEY-…"
            value={targetKey}
            onChange={(e) => {
              setTargetKey(e.target.value)
              setError(null)
            }}
            spellCheck={false}
            autoComplete="off"
          />
          <span className="muted small">
            {t('browserTransfer.targetKeyHint')}
          </span>
        </label>
        {includes && (
          <p className="muted small">
            {t('browserTransfer.includes', { items: includes })}
          </p>
        )}
        {error && (
          <div className="banner banner-danger" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>
    </Dialog>
  )
}

export function ReceiveBrowserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT()
  const toast = useToast()
  const { catalog } = useCatalogState()
  const fileRef = useRef<HTMLInputElement>(null)
  const [myKey, setMyKey] = useState<string | null>(null)
  const [pasted, setPasted] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    getBrowserPairingKey().then(
      (k) => {
        if (!cancelled) setMyKey(k)
      },
      (err) => {
        if (!cancelled) setError(errorMessage(err, t))
      },
    )
    return () => {
      cancelled = true
    }
  }, [open, t])

  const resetAndClose = () => {
    setPasted('')
    setError(null)
    setBusy(false)
    onClose()
  }

  const copyKey = async () => {
    if (!myKey) return
    try {
      await navigator.clipboard.writeText(myKey)
      toast(t('browserTransfer.keyCopied'))
    } catch {
      toast(t('share.copyFailed'))
    }
  }

  const doImport = async (text: string) => {
    setBusy(true)
    setError(null)
    try {
      const res = await importBrowserTransfer(text, catalog)
      const parts = [
        res.characterCount > 0 ? t('browserTransfer.countChars', { n: res.characterCount }) : null,
        res.hasObserver ? t('browserTransfer.countObserver') : null,
        res.settingCount > 0 ? t('browserTransfer.countSettings') : null,
      ].filter(Boolean)
      toast(
        parts.length > 0
          ? t('browserTransfer.restored', { items: parts.join(' · ') })
          : t('browserTransfer.restoredEmpty'),
      )
      resetAndClose()
      // Settings are read once at start: reload so they apply (after the toast has shown).
      if (res.settingCount > 0) window.setTimeout(() => window.location.reload(), 1200)
    } catch (err) {
      setError(errorMessage(err, t))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={resetAndClose}
      title={t('browserTransfer.receiveTitle')}
      subtitle={t('browserTransfer.receiveSub')}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={resetAndClose} disabled={busy}>
            {t('common.close')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void doImport(pasted)}
            disabled={busy || !pasted.trim()}
          >
            {t('browserTransfer.importBtn')}
          </button>
        </>
      }
    >
      <div className="stack gap-16">
        <div className="stack gap-6">
          <span className="label">{t('browserTransfer.yourKeyLabel')}</span>
          <div className="row gap-8">
            <input
              type="text"
              className="input mono"
              value={myKey ?? '…'}
              readOnly
              onFocus={(e) => e.currentTarget.select()}
              aria-label={t('browserTransfer.yourKeyLabel')}
            />
            <button type="button" className="btn btn-sm" onClick={() => void copyKey()} disabled={!myKey}>
              {t('browserTransfer.copyKey')}
            </button>
          </div>
          <span className="muted small">
            {t('browserTransfer.yourKeyHint')}
          </span>
        </div>

        <div className="stack gap-8">
          <span className="label">{t('browserTransfer.importLabel')}</span>
          <div className="row gap-8 wrap">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              {t('browserTransfer.chooseFile')}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void f.text().then(doImport)
                e.target.value = ''
              }}
            />
          </div>
          <textarea
            className="input mono"
            rows={4}
            placeholder={t('browserTransfer.pastePlaceholder')}
            value={pasted}
            onChange={(e) => {
              setPasted(e.target.value)
              setError(null)
            }}
            spellCheck={false}
          />
        </div>

        {error && (
          <div className="banner banner-danger" role="alert">
            <span>{error}</span>
          </div>
        )}
      </div>
    </Dialog>
  )
}
