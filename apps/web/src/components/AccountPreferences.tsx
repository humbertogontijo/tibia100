/**
 * The account's preferences, on one card on Account (`/account`): language and theme (also in the
 * header), which categories count towards the score (also on a character's score card), whether
 * the achievements plan counts quest resets (also on its list), and the Dream Scar turns the
 * visitor corrected (on Today). Each lives where it's used too; this is where they can all be
 * seen at once, and they move with the account export.
 */
import { COMPLETION_PARTS } from '@tibia100/shared/completion'
import { useCountResets, useScoreParts } from '../data/prefs'
import { useDreamScarOffsets } from '../data/dreamScar'
import { useTheme } from '../data/theme'
import { PART_LABEL } from '../lib/completion'
import { dreamScarBoss } from '../lib/rotations'
import { FilterCheck } from './ListControls'
import { LANGS, setLang, useLang, useT, type Lang } from '../i18n'

export function AccountPreferences() {
  const t = useT()
  const lang = useLang()
  const [theme, setTheme] = useTheme()
  const [parts, togglePart, resetParts] = useScoreParts()
  const [resets, setResets] = useCountResets()
  const [scar, setScar] = useDreamScarOffsets()
  const worlds = Object.keys(scar).sort()
  const now = Date.now()
  return (
    <div className="card prefs">
      <div className="prefs-row">
        <span className="prefs-label">{t('common.language')}</span>
        <select className="input prefs-select" value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t('common.language')}>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </div>

      <div className="prefs-row">
        <span className="prefs-label">{t('prefs.theme')}</span>
        <div className="row gap-4 wrap">
          {(['dark', 'light'] as const).map((th) => (
            <button key={th} type="button" className="chip" aria-pressed={theme === th} onClick={() => setTheme(th)}>
              {th === 'dark' ? t('prefs.dark') : t('prefs.light')}
            </button>
          ))}
        </div>
      </div>

      <div className="prefs-row">
        <span className="prefs-label">
          {t('prefs.score')}
          <span className="muted small">{t('prefs.scoreSub')}</span>
        </span>
        <div className="row gap-4 wrap">
          {COMPLETION_PARTS.map((p) => (
            <button key={p} type="button" className="chip" aria-pressed={parts.includes(p)} onClick={() => togglePart(p)}>
              {PART_LABEL[p]}
            </button>
          ))}
          {parts.length < COMPLETION_PARTS.length && (
            <button type="button" className="linkish small" onClick={resetParts}>
              {t('prefs.scoreAll')}
            </button>
          )}
        </div>
      </div>

      <div className="prefs-row">
        <span className="prefs-label">{t('prefs.plan')}</span>
        <FilterCheck label={t('planner.countResets')} checked={resets} hint={t('planner.resetsHelp')} onChange={setResets} />
      </div>

      <div className="prefs-row">
        <span className="prefs-label">
          {t('prefs.dreamScar')}
          <span className="muted small">{t('prefs.dreamScarSub')}</span>
        </span>
        {worlds.length ? (
          <ul className="prefs-list">
            {worlds.map((w) => (
              <li key={w}>
                <span>{t('prefs.dreamScarWorld', { world: w, boss: dreamScarBoss(w, now, scar[w]).boss })}</span>
                <button type="button" className="linkish small" onClick={() => setScar(w, null)}>
                  {t('prefs.dreamScarClear')}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <span className="muted small">{t('prefs.dreamScarNone')}</span>
        )}
      </div>
    </div>
  )
}
