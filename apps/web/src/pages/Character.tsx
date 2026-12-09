import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { CharacterCollections } from '../components/CharacterCollections'
import { CharacterView } from '../components/CharacterView'
import { localRef } from '../data/lookedUp'
import { IconCompare, IconMore, IconExport, IconTrash } from '../components/icons'
import { Dialog, Menu, useToast } from '../components/ui'
import { useCatalogState } from '../data/CatalogProvider'
import {
  defaultCharacter,
  deleteCharacter,
  PROFILE_MAX_AGE_MS,
  rememberLastCharacter,
  saveCharacter,
  updateCharacter,
  useCharacter,
  useCharacters,
  type Character,
} from '../data/characters'
import { findOnTibia, normalizeName } from '../data/lookup'

/**
 * Keep a character's details (world, vocation, level, sex) and tibia.com totals (achievement points,
 * unlocked titles) in step with TibiaData: refetch when they are missing or older than
 * `PROFILE_MAX_AGE_MS`. The details are never typed in; TibiaData is their source. Failures are
 * quiet; the character just keeps what it had.
 */
function useProfileRefresh(character: Character | undefined) {
  const id = character?.id
  const name = character?.name
  const stale =
    character != null &&
    character.source.kind !== 'shared' &&
    Date.now() - (Date.parse(character.profile?.checkedAt ?? '') || 0) > PROFILE_MAX_AGE_MS
  useEffect(() => {
    if (!id || !name || !stale) return
    let live = true
    findOnTibia(name).then(
      (t) => {
        if (!live || !t || normalizeName(t.name) !== normalizeName(name)) return
        updateCharacter(id, (c) => ({
          ...c,
          world: t.world || c.world,
          vocation: t.vocation || c.vocation,
          level: t.level || c.level,
          sex: t.sex,
          profile: { achievementPoints: t.achievementPoints, titles: t.unlockedTitles, checkedAt: new Date().toISOString() },
        }))
      },
      () => {},
    )
    return () => {
      live = false
    }
  }, [id, name, stale])
}
import { decodeShare, savedCopyOf, saveShared } from '../lib/share'
import { ExportCharacterDialog } from '../components/CharacterTransfer'
import { tr, useT } from '../i18n'

export function CharacterRedirect() {
  const characters = useCharacters()
  const target = defaultCharacter(characters)
  return <Navigate to={target ? `/c/${target.id}` : '/add'} replace />
}

export function CharacterPage() {
  const { id } = useParams()
  const character = useCharacter(id)
  const allCharacters = useCharacters()
  const switchList = useMemo(
    () =>
      [...allCharacters].sort((a, b) => {
        const aShared = a.source.kind === 'shared' ? 1 : 0
        const bShared = b.source.kind === 'shared' ? 1 : 0
        return aShared - bShared || b.updatedAt.localeCompare(a.updatedAt)
      }),
    [allCharacters],
  )
  const { catalog } = useCatalogState()
  const navigate = useNavigate()
  const toast = useToast()
  const [dialog, setDialog] = useState<'export' | 'delete' | null>(null)
  const t = useT()
  useProfileRefresh(character)
  useEffect(() => {
    if (character) rememberLastCharacter(character.id)
  }, [character?.id])

  if (!character) {
    return (
      <div className="empty card">
        <h3>{t('char.notFound')}</h3>
        <p>{t('char.notFoundText')}</p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          {t('char.goHome')}
        </Link>
      </div>
    )
  }
  if (!catalog) return <PageSkeleton />

  const editable = character.source.kind !== 'shared'

  return (
    <>
      <CharacterView
        catalog={catalog}
        character={character}
        characters={switchList}
        onSelectCharacter={(c) => navigate(`/c/${c.id}`)}
        editable={editable}
        onChange={(next) => saveCharacter(next)}
        afterSummary={<CharacterCollections catalog={catalog} character={character} canCreate={editable} />}
        banner={
          !editable ? (
            <div className="banner" style={{ marginBottom: 20 }}>
              <span className="grow">{t('char.readOnly')}</span>
            </div>
          ) : undefined
        }
        headerActions={
          <>
            <Link to={`/compare?a=${localRef(character.id)}`} className="btn">
              <IconCompare /> <span className="btn-label">{t('nav.compare')}</span>
            </Link>
            {editable && (
              <button type="button" className="btn" onClick={() => setDialog('export')}>
                <IconExport /> <span className="btn-label">{t('share.export')}</span>
              </button>
            )}
            <Menu
              trigger={(toggle) => (
                <button type="button" className="btn btn-icon" aria-label={t('char.more')} title={t('char.more')} onClick={toggle}>
                  <IconMore />
                </button>
              )}
            >
              <button type="button" role="menuitem" className="danger" onClick={() => setDialog('delete')}>
                <IconTrash /> {editable ? t('char.delete') : t('char.removeFromList')}
              </button>
            </Menu>
          </>
        }
      />

      <ExportCharacterDialog open={dialog === 'export'} onClose={() => setDialog(null)} character={character} />
      <Dialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title={t('char.deleteQ', { name: character.name })}
        subtitle={t('char.deleteSub')}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
              {t('char.keep')}
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                deleteCharacter(character.id)
                toast(t('char.deleted', { name: character.name }), { label: t('view.undo'), run: () => saveCharacter(character) })
                navigate('/')
              }}
            >
              <IconTrash /> {t('char.deleteBtn')}
            </button>
          </>
        }
      >
        <p className="muted">
          {t('char.willRemove', {
            ach: character.achievement.length,
            bosses: character.bosstiary.length,
            outfits: Object.keys(character.outfit).length,
          })}
        </p>
      </Dialog>
    </>
  )
}

/** `/s#<payload>`: a character someone shared. View it, then save it to compare. */
export function SharedCharacterPage() {
  const { hash } = useLocation()
  const { catalog } = useCatalogState()
  useCharacters() // re-render when the saved list changes
  const navigate = useNavigate()
  const toast = useToast()
  const [shared] = useState(() => decodeShare(hash))
  const t = useT()

  if (!shared) {
    return (
      <div className="empty card">
        <h3>{t('char.broken')}</h3>
        <p>{t('char.brokenText')}</p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          {t('char.goHome')}
        </Link>
      </div>
    )
  }
  if (!catalog) return <PageSkeleton />

  const existing = savedCopyOf(shared)

  function save() {
    const { character, updated } = saveShared(shared!)
    toast(updated ? t('share.updated', { name: character.name }) : t('char.savedToList', { name: character.name }))
    return character
  }

  return (
    <CharacterView
      catalog={catalog}
      character={shared}
      editable={false}
      banner={
        <div className="banner banner-accent" style={{ marginBottom: 20 }}>
          <span className="grow">
            {tr('char.sharedBanner', { name: <b>{shared.name}</b> })}
          </span>
          <button type="button" className="btn btn-sm" onClick={() => navigate(`/c/${save().id}`)}>
            {existing ? t('share.updateCopy') : t('common.save')}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/compare?b=${localRef(save().id)}`)}>
            {t('char.compareMine')}
          </button>
        </div>
      }
    />
  )
}

export function PageSkeleton() {
  const t = useT()
  return (
    <div className="stack gap-16" aria-busy="true" aria-label={t('details.loading')}>
      <div className="row gap-16">
        <div className="skeleton" style={{ width: 72, height: 72, borderRadius: 20 }} />
        <div className="stack gap-8 grow">
          <div className="skeleton" style={{ width: '40%', height: 28 }} />
          <div className="skeleton" style={{ width: '25%', height: 16 }} />
        </div>
      </div>
      <div className="skeleton" style={{ height: 90 }} />
      <div className="skeleton" style={{ height: 420 }} />
    </div>
  )
}

