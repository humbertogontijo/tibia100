/** A character picker: "none", your own characters, then the shared ones in a group of their own. */
import type { Character } from '../data/characters'
import { useT } from '../i18n'

export function CharacterSelect({
  characters,
  value,
  onChange,
  id,
  className = 'select',
}: {
  characters: Character[]
  value: string
  onChange: (id: string) => void
  id?: string
  className?: string
}) {
  const t = useT()
  const mine = characters.filter((c) => c.source.kind !== 'shared')
  const shared = characters.filter((c) => c.source.kind === 'shared')
  const option = (c: Character) => (
    <option key={c.id} value={c.id}>
      {c.name}
    </option>
  )
  return (
    <select id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t('map.noCharacter')}</option>
      {mine.map(option)}
      {shared.length > 0 && <optgroup label={t('map.sharedCharacters')}>{shared.map(option)}</optgroup>}
    </select>
  )
}
