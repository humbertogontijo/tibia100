/**
 * Extras: things a character can have that say nothing about how far it got, so they have no rarity
 * and stay out of the score. Charms (with their stage), and outfits and mounts sold in the store.
 * Shown under the matching tab (charms, outfits, mounts); while editing, every one is listed and
 * ticks on and off (charms step through their stages).
 */
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'

export type ExtrasKind = 'charms' | 'storeOutfit' | 'storeMount'

const ROMAN = ['', 'I', 'II', 'III']
const TITLE = { charms: 'extras.charms', storeOutfit: 'extras.storeOutfit', storeMount: 'extras.storeMount' } as const

export function ExtrasPanel({
  catalog,
  character,
  kind,
  editable,
  onChange,
  all = false,
}: {
  catalog: Catalog
  character: Character
  kind: ExtrasKind
  editable: boolean
  onChange?: (next: Character) => void
  /** List every item, owned or not (not only while editing). */
  all?: boolean
}) {
  const t = useT()
  const items: { key: string; name: string; group?: string }[] =
    kind === 'charms'
      ? catalog.charm.map((c) => ({ key: c.key, name: c.name, group: c.type }))
      : kind === 'storeOutfit'
        ? catalog.storeOutfit
        : catalog.storeMount
  if (!items.length) return null

  const level = (key: string): number => {
    if (kind === 'charms') return character.charms?.[key] ?? 0
    if (kind === 'storeOutfit') return character.storeOutfit?.[key] != null ? 1 : 0
    return character.storeMount?.includes(key) ? 1 : 0
  }
  const shown = editable || all ? items : items.filter((i) => level(i.key) > 0)
  if (!shown.length) return null

  function bump(key: string) {
    if (!onChange) return
    const now = level(key)
    if (kind === 'charms') {
      const charms = { ...character.charms }
      if (now >= 3) delete charms[key]
      else charms[key] = now + 1
      onChange({ ...character, charms })
    } else if (kind === 'storeOutfit') {
      const storeOutfit = { ...character.storeOutfit }
      if (now) delete storeOutfit[key]
      else storeOutfit[key] = 0
      onChange({ ...character, storeOutfit })
    } else {
      const set = new Set(character.storeMount ?? [])
      if (now) set.delete(key)
      else set.add(key)
      onChange({ ...character, storeMount: [...set] })
    }
  }

  const label = (i: { key: string; name: string }) => {
    const n = level(i.key)
    if (kind === 'charms') return n ? `${i.name} ${ROMAN[n]}` : i.name
    const addons = kind === 'storeOutfit' ? character.storeOutfit?.[i.key] : undefined
    return addons ? `${i.name} · ${addons === 3 ? t('cat.fullAddons') : t('cat.addonN', { n: addons })}` : i.name
  }

  const groups = kind === 'charms' ? ['Major', 'Minor'] : [undefined]
  return (
    <div className="card card-pad extras-panel">
      <h3 className="extras-title">
        {t(TITLE[kind])}{' '}
        <span className="muted small">
          {t('extras.count', { n: items.filter((i) => level(i.key) > 0).length, total: items.length })}
        </span>
      </h3>
      <p className="muted small">{editable ? t(kind === 'charms' ? 'extras.editCharms' : 'extras.edit') : t('extras.note')}</p>
      {groups.map((g) => {
        const list = shown.filter((i) => i.group === g)
        if (!list.length) return null
        return (
          <div key={g ?? 'all'} style={{ marginTop: 10 }}>
            {g && <div className="muted small" style={{ marginBottom: 6 }}>{t(g === 'Major' ? 'extras.major' : 'extras.minor')}</div>}
            <div className="chips">
              {list.map((i) =>
                editable ? (
                  <button key={i.key} type="button" className="chip" aria-pressed={level(i.key) > 0} onClick={() => bump(i.key)}>
                    {label(i)}
                  </button>
                ) : (
                  <span key={i.key} className="chip" aria-pressed={level(i.key) > 0}>
                    {label(i)}
                  </span>
                ),
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
