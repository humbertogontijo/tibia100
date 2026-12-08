/**
 * A character's build: planners for what the character is building toward rather than what it has
 * collected. Each planner is a tab at /c/<id>/build/<planner>: the charm planner (`charms`) and the
 * Fragment Workshop (`workshop`); a Wheel of Destiny builder would sit beside them. Changes save
 * straight away (no edit mode); shared characters are read-only.
 */
import { Link, NavLink, Navigate, useParams } from 'react-router-dom'
import { CharmsPanel } from '../components/CharmsPanel'
import { WorkshopPanel } from '../components/WorkshopPanel'
import { Avatar, characterMeta } from '../components/CharacterBits'
import { useCatalogState } from '../data/CatalogProvider'
import { saveCharacter, useCharacter } from '../data/characters'
import { useT } from '../i18n'

export const BUILD_PLANNERS = ['charms', 'workshop'] as const
export type BuildPlanner = (typeof BUILD_PLANNERS)[number]

export function CharacterBuildPage() {
  const { id, planner } = useParams()
  const character = useCharacter(id)
  const { catalog } = useCatalogState()
  const t = useT()
  if (!character) return <Navigate to="/" replace />
  if (!BUILD_PLANNERS.includes(planner as BuildPlanner)) return <Navigate to={`/c/${character.id}/build/${BUILD_PLANNERS[0]}`} replace />
  if (!catalog) return <div className="card card-pad muted">{t('common.loading')}</div>
  const editable = character.source.kind !== 'shared'
  const onChange = editable ? (next: typeof character) => saveCharacter(next) : undefined
  const label = (k: BuildPlanner) => (k === 'charms' ? t('charms.title') : t('workshop.title'))
  return (
    <div>
      <header className="char-head tool-head">
        <Avatar catalog={catalog} character={character} />
        <div className="grow">
          <p className="small muted">
            <Link to={`/c/${character.id}`}>← {character.name}</Link>
          </p>
          <h1>{t('build.title')}</h1>
          <div className="meta">{characterMeta(character).join(' · ')}</div>
        </div>
      </header>
      {!editable && <div className="banner" style={{ marginBottom: 16 }}>{t('char.readOnly')}</div>}
      <div className="tabs" role="tablist" aria-label={t('build.title')}>
        {BUILD_PLANNERS.map((k) => (
          <NavLink key={k} to={`/c/${character.id}/build/${k}`} role="tab" aria-selected={k === planner}>
            {label(k)}
          </NavLink>
        ))}
      </div>
      {planner === 'charms' ? (
        <CharmsPanel catalog={catalog} character={character} editable={editable} onChange={onChange} />
      ) : (
        <WorkshopPanel catalog={catalog} character={character} editable={editable} onChange={onChange} />
      )}
    </div>
  )
}

/** Old /c/<id>/<tool> links: the planners moved under /build; screenshot reading is in edit mode. */
export function OldCharacterToolRedirect() {
  const { id, tool } = useParams()
  if (tool === 'charms' || tool === 'workshop') return <Navigate to={`/c/${id}/build/${tool}`} replace />
  return <Navigate to={`/c/${id}${tool === 'scan' ? '?tab=charm' : ''}`} replace />
}
