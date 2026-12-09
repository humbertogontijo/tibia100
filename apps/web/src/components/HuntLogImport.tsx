/**
 * Bestiary and bosstiary kills from the game's Hunting Session Analyser: the player pastes what
 * "Copy to Clipboard" gives, reviews what each creature gains, and applying puts it in the edit
 * draft. Read in the browser, never uploaded (see `lib/huntLog.ts`).
 */
import { useMemo, useState } from 'react'
import { STEP_LABEL, type Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { applyHunt, markImported, parseHuntLog, planHunt, wasImported, type HuntGain } from '../lib/huntLog'
import { fmt, useT } from '../i18n'

const gainId = (g: HuntGain) => `${g.metric}:${g.key}`

export function HuntLogImport({
  catalog,
  character,
  onApply,
}: {
  catalog: Catalog
  character: Character
  onApply: (next: Character, n: number) => void
}) {
  const t = useT()
  const [text, setText] = useState('')
  const parsed = useMemo(() => (text.trim() ? parseHuntLog(text) : null), [text])
  const session = parsed?.ok ? parsed.session : null
  const plan = useMemo(() => (session ? planHunt(catalog, character, session) : null), [catalog, character, session])
  const seen = session ? wasImported(character.id, session) : false
  // Everything starts picked unless this session was already imported here.
  const [unpicked, setUnpicked] = useState<Set<string>>(new Set())
  const picked = plan ? plan.gains.filter((g) => !seen === !unpicked.has(gainId(g))) : []
  const toggle = (id: string) =>
    setUnpicked((u) => {
      const next = new Set(u)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const nameOf = (g: HuntGain) => catalog.index[g.metric].get(g.key)?.name ?? g.key

  const stepText = (g: HuntGain, step: number | null) => (step == null ? t('hunt.notStarted') : STEP_LABEL[g.metric][step])

  return (
    <div className="scan">
      <section className="scan-step">
        <p className="muted">{t('hunt.intro')}</p>
        <textarea
          className="textarea code"
          rows={6}
          value={text}
          placeholder={t('hunt.placeholder')}
          aria-label={t('hunt.title')}
          onChange={(e) => {
            setText(e.target.value)
            setUnpicked(new Set())
          }}
        />
        {parsed && !parsed.ok && <p className="small text-danger">{parsed.error === 'noSession' ? t('hunt.noSession') : t('hunt.noKills')}</p>}
        {session && (
          <p className="small muted">
            {t('hunt.session', { from: session.from, to: session.to })}
            {seen && <b className="text-danger"> · {t('hunt.seen')}</b>}
          </p>
        )}
      </section>

      {plan && plan.gains.length > 0 && (
        <section className="scan-step">
          <h2 className="section-title">{t('scan.review')}</h2>
          <table className="scan-table">
            <thead>
              <tr>
                <th />
                <th>{t('scan.creature')}</th>
                <th>{t('hunt.killed')}</th>
                <th>{t('scan.now')}</th>
                <th>{t('hunt.after')}</th>
              </tr>
            </thead>
            <tbody>
              {plan.gains.map((g) => {
                const id = gainId(g)
                return (
                  <tr key={id} className={g.stepUp ? undefined : 'muted'}>
                    <td>
                      <input type="checkbox" checked={picked.includes(g)} aria-label={nameOf(g)} onChange={() => toggle(id)} />
                    </td>
                    <td>
                      {nameOf(g)}
                      {g.metric === 'bosstiary' && <span className="scan-badges"><span className="tag tag-outline">{t('scan.boss')}</span></span>}
                    </td>
                    <td className="small num">{fmt(g.count)}</td>
                    <td className="small">
                      {stepText(g, g.before.step)}
                      {g.before.kills != null ? ` · ${t('scan.kills', { n: fmt(g.before.kills) })}` : ''}
                    </td>
                    <td className="small">
                      <b>{stepText(g, g.after.step)}</b>
                      {' · '}
                      {g.after.kills != null ? t('scan.kills', { n: fmt(g.after.kills) }) : t('scan.killsAtLeast', { n: fmt(g.after.killsAtLeast) })}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {plan.unknown.length > 0 && (
            <p className="small muted">{t('hunt.unknown', { names: plan.unknown.map((u) => u.name).join(', ') })}</p>
          )}
          <div className="scan-actions">
            <button
              className="btn btn-primary"
              disabled={!picked.length}
              onClick={() => {
                markImported(character.id, session!)
                onApply(applyHunt(character, picked), picked.length)
              }}
            >
              {t('scan.apply', { n: picked.length })}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
