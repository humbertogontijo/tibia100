/**
 * One monster of the spawn chances list, opened from its row: the same details the bestiary and
 * bosstiary lists open (its Cyclopedia sheet with the character's progress, loot, rarity), with
 * its spawn statistics on the picked world. A world spawn in neither list gets the statistics alone.
 */
import type { Catalog, MonsterMetric } from '../data/catalog'
import type { Character } from '../data/characters'
import { useT } from '../i18n'
import { EntryDetailsDialog } from './EntryDetails'
import { canUpdate, useSaveCharacter } from './EntryEditor'
import { MonsterSpawn } from './MonsterSpawn'
import { Dialog } from './ui'

export function SpawnChanceDialog({
  monsterKey,
  name,
  world,
  catalog,
  character,
  onClose,
}: {
  monsterKey: string | null
  name: string
  world: string
  catalog: Catalog
  /** The selected character: its progress on the monster is shown. */
  character: Character | null
  onClose: () => void
}) {
  const t = useT()
  const save = useSaveCharacter()
  const metric = monsterKey ? monsterMetric(catalog, monsterKey) : null
  if (monsterKey && metric) {
    return (
      <EntryDetailsDialog
        catalog={catalog}
        metric={metric}
        entry={catalog.index[metric].get(monsterKey) ?? null}
        onClose={onClose}
        character={character ?? undefined}
        world={world}
        onUpdate={character && canUpdate(character) ? (next) => save(character, next) : undefined}
      />
    )
  }
  return (
    <Dialog open={!!monsterKey} onClose={onClose} title={name} subtitle={t('spawnCh.onWorld', { world })} wide={640}>
      {monsterKey && <MonsterSpawn monsterKey={monsterKey} world={world} />}
    </Dialog>
  )
}

/** Which cyclopedia list a monster is in: the bosstiary first (as the list's sprites). */
export function monsterMetric(catalog: Catalog, key: string): MonsterMetric | null {
  return catalog.index.bosstiary.has(key) ? 'bosstiary' : catalog.index.bestiary.has(key) ? 'bestiary' : null
}

/** A character's progress on a monster: its list, whether it's in it, and its step there (undefined: unknown). */
export function progressOf(catalog: Catalog, character: Character, key: string) {
  const metric = monsterMetric(catalog, key)
  if (!metric) return null
  const listed = character[metric].includes(key)
  return { metric, listed, step: listed ? character.steps?.[metric]?.[key] : undefined }
}
