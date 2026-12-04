import { useMemo, useState, type ClipboardEvent } from 'react'
import { METRIC_LABEL, METRIC_SINGULAR, type Catalog, type Metric } from '../data/catalog'
import type { Character } from '../data/characters'
import {
  htmlFromClipboard,
  parseAchievementPage,
  parseNameList,
  PlainTextPasteError,
  type AchievementPageResult,
} from '../lib/importers'
import { IconAlert, IconExternal, IconPaste } from './icons'
import { Dialog, Segmented } from './ui'

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = isMac ? '⌘' : 'Ctrl'

export function tibiaEditUrl(name: string): string {
  return `https://www.tibia.com/account/?subtopic=accountmanagement&page=changecharacterinformation&name=${encodeURIComponent(
    name,
  ).replace(/%20/g, '+')}`
}

type Mode = 'replace' | 'merge'

export function AchievementImportDialog({
  open,
  onClose,
  catalog,
  character,
  onImport,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  character: Character
  onImport: (ids: string[], mode: Mode) => void
}) {
  const [result, setResult] = useState<AchievementPageResult | null>(null)
  const [error, setError] = useState<'plain' | 'empty' | null>(null)
  const [mode, setMode] = useState<Mode>('replace')

  function reset() {
    setResult(null)
    setError(null)
    setMode('replace')
  }

  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    e.preventDefault()
    try {
      const html = htmlFromClipboard(e.clipboardData)
      const parsed = parseAchievementPage(html, catalog)
      if (!parsed.listed) {
        setResult(null)
        setError('empty')
        return
      }
      setError(null)
      setResult(parsed)
    } catch (err) {
      setResult(null)
      setError(err instanceof PlainTextPasteError ? 'plain' : 'empty')
    }
  }

  const known = result?.earned.filter((id) => catalog.index.achievement.has(id)) ?? []
  const nameMismatch =
    result?.character && result.character.name.toLowerCase() !== character.name.toLowerCase()

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset()
        onClose()
      }}
      title="Import achievements from Tibia.com"
      subtitle="Takes about a minute. Nothing is sent anywhere: the page you copy is read right here in your browser."
      footer={
        <>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              reset()
              onClose()
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!known.length}
            onClick={() => {
              onImport(known, mode)
              reset()
              onClose()
            }}
          >
            {known.length ? `Import ${known.length} achievements` : 'Import'}
          </button>
        </>
      }
    >
      <ol className="howto">
        <li>
          <div>
            <b>Open your character's page on Tibia.com</b>
            <p>
              Log in, go to <i>Account Management</i> and click <i>Edit</i> next to {character.name}. The page lists every
              achievement under “Display Character Achievements”.
            </p>
            <a className="btn btn-sm" style={{ marginTop: 8 }} href={tibiaEditUrl(character.name)} target="_blank" rel="noreferrer">
              Open Tibia.com <IconExternal />
            </a>
          </div>
        </li>
        <li>
          <div>
            <b>Copy the whole page</b>
            <p>
              Press <kbd>{MOD}</kbd> + <kbd>A</kbd> to select everything, then <kbd>{MOD}</kbd> + <kbd>C</kbd> to copy.
            </p>
          </div>
        </li>
        <li>
          <div className="stack gap-8">
            <b>Paste it here</b>
            <div style={{ position: 'relative' }}>
              <textarea
                className={result ? 'dropzone ok' : 'dropzone'}
                style={{ width: '100%', resize: 'none', color: 'transparent', caretColor: 'transparent' }}
                aria-label="Paste the Tibia.com page here"
                value=""
                onChange={() => {}}
                onPaste={onPaste}
              />
              <div
                className="row gap-8"
                style={{ position: 'absolute', inset: 0, justifyContent: 'center', pointerEvents: 'none', color: 'var(--text-2)' }}
              >
                {result ? (
                  <span style={{ textAlign: 'center' }}>
                    <b style={{ color: 'var(--ok)' }}>Page read ✓</b>
                    <br />
                    <span className="small">Paste again to replace</span>
                  </span>
                ) : (
                  <>
                    <IconPaste />
                    <span>
                      Click here and press <kbd>{MOD}</kbd> + <kbd>V</kbd>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        </li>
      </ol>

      {error === 'plain' && (
        <div className="banner banner-danger" style={{ marginTop: 16 }}>
          <IconAlert />
          <span>
            Your browser pasted plain text, which doesn't say which achievements you have earned. Use a desktop browser,
            or on the Tibia.com page open the page source (<kbd>{MOD}</kbd> + <kbd>U</kbd>), copy all of it, and paste
            that here instead.
          </span>
        </div>
      )}
      {error === 'empty' && (
        <div className="banner banner-danger" style={{ marginTop: 16 }}>
          <IconAlert />
          <span>
            That doesn't look like the character edit page. Make sure you copied the page with the “Display Character
            Achievements” list.
          </span>
        </div>
      )}

      {result && (
        <div className="stack gap-12" style={{ marginTop: 16 }}>
          <div className="result-card">
            <div className="big-num">{known.length}</div>
            <div className="grow">
              <b>achievements earned</b>
              <div className="muted small">
                out of {result.listed} listed
                {result.character ? ` for ${result.character.name}` : ''}
              </div>
            </div>
            <Segmented
              label="Import mode"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'replace', label: 'Replace' },
                { value: 'merge', label: 'Add to mine' },
              ]}
            />
          </div>
          {nameMismatch && (
            <div className="banner">
              <IconAlert />
              <span>
                This page belongs to <b>{result.character!.name}</b>, not {character.name}. You can still import it.
              </span>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

export function PasteListDialog({
  open,
  onClose,
  catalog,
  metric,
  onImport,
}: {
  open: boolean
  onClose: () => void
  catalog: Catalog
  metric: Exclude<Metric, 'outfit'> | 'outfit'
  onImport: (keys: string[]) => void
}) {
  const [text, setText] = useState('')
  const parsed = useMemo(() => (text.trim() ? parseNameList(text, catalog, metric) : null), [text, catalog, metric])
  const label = METRIC_LABEL[metric].toLowerCase()
  const close = () => {
    setText('')
    onClose()
  }
  return (
    <Dialog
      open={open}
      onClose={close}
      title={`Paste a list of ${label}`}
      subtitle={`One ${METRIC_SINGULAR[metric]} per line (commas work too). We match names against the full catalog and forgive small typos.`}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!parsed?.matches.length}
            onClick={() => {
              onImport(parsed!.matches.map((m) => m.key))
              close()
            }}
          >
            {parsed?.matches.length ? `Add ${parsed.matches.length} ${label}` : 'Add'}
          </button>
        </>
      }
    >
      <textarea
        className="textarea"
        rows={8}
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={
          metric === 'bestiary'
            ? 'Dragon Lord\nFrost Dragon\nUndead Dragon'
            : metric === 'bosstiary'
              ? 'Ferumbras\nGhazbaran\nThe Pale Count'
              : metric === 'achievement'
                ? 'Allow Cookies?\nDragon Lord\nSteppe Elegance'
                : `First ${METRIC_SINGULAR[metric]}\nSecond ${METRIC_SINGULAR[metric]}`
        }
      />
      {parsed && (
        <div className="stack gap-12" style={{ marginTop: 14 }}>
          <div>
            <div className="field-label" style={{ marginBottom: 6 }}>
              Matched {parsed.matches.length}
            </div>
            <div className="match-list">
              {parsed.matches.map((m) => (
                <span
                  key={m.key}
                  className={m.fuzzy ? 'match fuzzy' : 'match'}
                  title={m.fuzzy ? `“${m.line}” looked like ${m.name}` : undefined}
                >
                  {m.name}
                </span>
              ))}
            </div>
          </div>
          {parsed.unmatched.length > 0 && (
            <div>
              <div className="field-label" style={{ marginBottom: 6 }}>
                Not recognised {parsed.unmatched.length}
              </div>
              <div className="match-list">
                {parsed.unmatched.map((u, i) => (
                  <span key={`${u}-${i}`} className="match bad">
                    {u}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}
