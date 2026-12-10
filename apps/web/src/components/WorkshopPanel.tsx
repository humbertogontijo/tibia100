/**
 * Fragment Workshop: the grade (I–IV) of each gem mod the character has, as the Gem Atelier shows
 * them. General mods and the character's vocation's (basic mods for druids and sorcerers are
 * shared: "Mage"); every vocation's on request. Not part of the score.
 */
import { useMemo, useState } from 'react'
import type { Catalog, GemModEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'
import { Segmented } from './ui'

const ROMAN = ['', 'I', 'II', 'III', 'IV']
const GRADES = 4

/** The wiki's vocation groups a character's vocation reads from ("Elite Knight" → Knight). */
function modVocations(vocation: string): string[] {
  const v = vocation.toLowerCase()
  if (v.includes('knight')) return ['Knight']
  if (v.includes('paladin')) return ['Paladin']
  if (v.includes('druid')) return ['Druid', 'Mage']
  if (v.includes('sorcerer')) return ['Sorcerer', 'Mage']
  if (v.includes('monk')) return ['Monk']
  return []
}

type Scope = 'mine' | 'all'

export function WorkshopPanel({
  catalog,
  character,
  editable,
  onChange,
}: {
  catalog: Catalog
  character: Character
  editable: boolean
  onChange?: (next: Character) => void
}) {
  const t = useT()
  const own = useMemo(() => modVocations(character.vocation), [character.vocation])
  const [scope, setScope] = useState<Scope>(own.length ? 'mine' : 'all')
  const [query, setQuery] = useState('')
  const grades = useMemo(() => character.gemMods ?? {}, [character.gemMods])

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const show = (m: GemModEntry) =>
      (scope === 'all' || m.voc === 'General' || own.includes(m.voc) || grades[m.key] != null) &&
      (!q || m.name.toLowerCase().includes(q)) &&
      (editable || grades[m.key] != null)
    const out = new Map<string, GemModEntry[]>()
    for (const m of catalog.gemMod) {
      if (!show(m)) continue
      const g = `${m.kind}:${m.voc}`
      out.set(g, [...(out.get(g) ?? []), m])
    }
    return [...out.entries()]
  }, [catalog, scope, query, own, grades, editable])

  if (!catalog.gemMod.length) return null
  const tracked = Object.keys(grades).filter((k) => catalog.extraIndex.gemMod.has(k))
  const maxed = tracked.filter((k) => grades[k] === GRADES).length

  function setGrade(key: string, grade: number) {
    if (!onChange) return
    const gemMods = { ...character.gemMods }
    if (grade <= 0) delete gemMods[key]
    else gemMods[key] = grade
    onChange({ ...character, gemMods })
  }

  return (
    <div className="card card-pad workshop-panel">
      <div className="workshop-head">
        <div className="grow">
          <h3 className="extras-title">{t('workshop.title')}</h3>
          <p className="muted small">
            {t('workshop.summary', { n: tracked.length, maxed })}
            {!own.length && ` · ${t('workshop.noVocation')}`}
          </p>
        </div>
        {own.length > 0 && (
          <Segmented
            label={t('workshop.scope')}
            value={scope}
            onChange={setScope}
            options={[
              { value: 'mine', label: t('workshop.mine') },
              { value: 'all', label: t('workshop.all') },
            ]}
          />
        )}
      </div>
      <input
        className="input input-sm workshop-search"
        type="search"
        value={query}
        placeholder={t('workshop.search')}
        onChange={(e) => setQuery(e.target.value)}
      />
      {!groups.length && <p className="muted small">{editable ? t('workshop.noMatch') : t('workshop.none')}</p>}
      {groups.map(([g, mods]) => {
        const [kind, voc] = g.split(':')
        return (
          <section key={g} className="charm-group">
            <div className="muted small charm-group-head">
              {t(kind === 'supreme' ? 'workshop.supreme' : 'workshop.basic')} · {t(`workshop.voc.${voc as 'General'}`)}
            </div>
            <ul className="charm-list workshop-list">
              {mods.map((m) => {
                const grade = grades[m.key] ?? 0
                return (
                  <li key={m.key} className={grade ? 'charm-row on' : 'charm-row'}>
                    <span className="grow charm-name" title={m.name}>
                      {m.name}
                    </span>
                    <span className={`step-bar${grade === GRADES ? ' done' : ''}${editable ? ' editable' : ''}`}>
                      <span className="segs">
                        {Array.from({ length: GRADES }, (_, i) => i + 1).map((s) =>
                          editable ? (
                            <button
                              key={s}
                              type="button"
                              className={`seg-step${grade >= s ? ' on' : ''}`}
                              aria-pressed={grade >= s}
                              aria-label={`${m.name} ${ROMAN[s]}`}
                              title={`${ROMAN[s]} · ${m.grades[s - 1] ?? ''}`}
                              onClick={() => setGrade(m.key, grade === s ? s - 1 : s)}
                            />
                          ) : (
                            <span key={s} className={`seg-step${grade >= s ? ' on' : ''}`} />
                          ),
                        )}
                      </span>
                    </span>
                    {grade > 0 && <span className="small charm-next">{`${ROMAN[grade]} ${m.grades[grade - 1] ?? ''}`}</span>}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
