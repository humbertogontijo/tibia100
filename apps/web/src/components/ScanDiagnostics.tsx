/**
 * While Cyclopedia reading diagnostics are on (../lib/scanDiagnostics): how much is recorded, a note
 * to drop in at the moment something looks wrong, and the download. Shown in `ScreenshotImport`.
 */
import { useEffect, useState } from 'react'
import { onScanLogChange, scanLog } from '../lib/scanDiagnostics'
import { useT } from '../i18n'

export function ScanDiagnostics() {
  const t = useT()
  const [, setTick] = useState(0)
  const [note, setNote] = useState('')
  useEffect(() => {
    // Hidden tabs record often; repaint at most once a second.
    let pending = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const off = onScanLogChange(() => {
      if (pending) return
      pending = true
      timer = setTimeout(() => {
        pending = false
        setTick((n) => n + 1)
      }, 1000)
    })
    const onVisibility = () => scanLog()?.event('visibility', { hidden: document.hidden })
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      off()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  const log = scanLog()
  if (!log) return null
  const addNote = () => {
    if (!note.trim()) return
    log.event('note', { text: note.trim() })
    setNote('')
  }
  return (
    <div className="scan-diag small">
      <span className="muted">{t('scan.diagOn', { n: log.size })}</span>
      <input
        className="input"
        value={note}
        placeholder={t('scan.diagNote')}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') addNote()
        }}
      />
      <button className="btn" onClick={addNote} disabled={!note.trim()}>
        {t('scan.diagAddNote')}
      </button>
      <button className="btn" onClick={() => void log.download()}>
        {t('scan.diagDownload')}
      </button>
    </div>
  )
}
