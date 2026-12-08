/**
 * Quests inside quest lines (an extra: the score counts quest lines). A quest line is a quest log
 * entry; Tibia Tales, the Adventurers Guild and the like hold several quests, and lines we don't
 * track hold the quests Tibia Draptor lists. A tracked line that is a single quest isn't repeated
 * here: its own row is that quest. While editing, every line is listed and a quest steps through
 * in progress → done → not started.
 */
import type { Catalog, QuestLineEntry } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'

const ACTIVE = 1
const DONE = 2

export function QuestsPanel({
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
  const lines = catalog.questLine.filter((l) => l.quests.length > (l.tracked ? 1 : 0))
  if (!lines.length) return null
  const stage = (key: string) => character.subquest?.[key] ?? 0
  const all = lines.flatMap((l) => l.quests)
  const started = (l: QuestLineEntry) => l.quests.some((k) => stage(k) > 0)
  const shown = editable ? lines : lines.filter(started)
  if (!shown.length) return null

  function bump(key: string) {
    if (!onChange) return
    const next = (stage(key) + 1) % 3
    const subquest = { ...character.subquest }
    if (next) subquest[key] = next
    else delete subquest[key]
    onChange({ ...character, subquest })
  }

  return (
    <div className="card card-pad extras-panel">
      <h3 className="extras-title">
        {t('quests.title')}{' '}
        <span className="muted small">{t('extras.count', { n: all.filter((k) => stage(k) === DONE).length, total: all.length })}</span>
      </h3>
      <p className="muted small">{editable ? t('quests.edit') : t('quests.note')}</p>
      {shown.map((l) => {
        const quests = editable ? l.quests : l.quests.filter((k) => stage(k) > 0)
        return (
          <div key={l.key} style={{ marginTop: 10 }}>
            <div className="muted small" style={{ marginBottom: 6 }}>
              {l.name}
            </div>
            <div className="chips">
              {quests.map((k) => {
                const q = catalog.extraIndex.subquest.get(k)
                if (!q) return null
                const n = stage(k)
                const label = (
                  <>
                    {q.name}
                    {n === ACTIVE && <span className="tag tag-progress">{t('cat.inProgress')}</span>}
                  </>
                )
                return editable ? (
                  <button key={k} type="button" className="chip" aria-pressed={n === DONE} onClick={() => bump(k)}>
                    {label}
                  </button>
                ) : (
                  <span key={k} className="chip" aria-pressed={n === DONE}>
                    {label}
                  </span>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}
