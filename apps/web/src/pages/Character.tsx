import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { CharacterView } from '../components/CharacterView'
import { localRef } from '../data/lookedUp'
import { IconCompare, IconEdit, IconMore, IconShare, IconTrash } from '../components/icons'
import { Combobox, Dialog, Menu, Segmented, useToast } from '../components/ui'
import { useCatalogState } from '../data/CatalogProvider'
import {
  deleteCharacter,
  PROFILE_MAX_AGE_MS,
  saveCharacter,
  updateCharacter,
  useCharacter,
  useCharacters,
  type Character,
} from '../data/characters'
import { findOnTibia, normalizeName } from '../data/lookup'

/**
 * Keep a character's tibia.com totals (achievement points, unlocked titles) and level fresh: refetch
 * from TibiaData when they are missing or older than `PROFILE_MAX_AGE_MS`. Failures are quiet; the
 * score just keeps using what it had.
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
          level: t.level || c.level,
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
import { ShareDialog } from '../components/ShareCharacter'
import { tr, useT } from '../i18n'

export function CharacterPage() {
  const { id } = useParams()
  const character = useCharacter(id)
  const { catalog } = useCatalogState()
  const navigate = useNavigate()
  const toast = useToast()
  const [dialog, setDialog] = useState<'share' | 'edit' | 'delete' | null>(null)
  const t = useT()
  useProfileRefresh(character)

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
        editable={editable}
        onChange={(next) => saveCharacter(next)}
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
              <IconCompare /> {t('nav.compare')}
            </Link>
            {editable && (
              <button type="button" className="btn" onClick={() => setDialog('share')}>
                <IconShare /> {t('share.share')}
              </button>
            )}
            <Menu
              trigger={(toggle) => (
                <button type="button" className="btn btn-icon" aria-label={t('char.more')} onClick={toggle}>
                  <IconMore />
                </button>
              )}
            >
              {editable && (
                <button type="button" role="menuitem" onClick={() => setDialog('edit')}>
                  <IconEdit /> {t('char.editDetails')}
                </button>
              )}
              <button type="button" role="menuitem" className="danger" onClick={() => setDialog('delete')}>
                <IconTrash /> {editable ? t('char.delete') : t('char.removeFromList')}
              </button>
            </Menu>
          </>
        }
      />

      <ShareDialog open={dialog === 'share'} onClose={() => setDialog(null)} character={character} />
      <EditDetailsDialog
        open={dialog === 'edit'}
        onClose={() => setDialog(null)}
        character={character}
        worlds={catalog.worlds}
        onSave={(c) => {
          saveCharacter(c)
          toast(t('char.detailsSaved'))
        }}
      />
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

function EditDetailsDialog({
  open,
  onClose,
  character,
  worlds,
  onSave,
}: {
  open: boolean
  onClose: () => void
  character: Character
  worlds: string[]
  onSave: (c: Character) => void
}) {
  const [draft, setDraft] = useState(character)
  const [lastOpen, setLastOpen] = useState(false)
  const t = useT()
  if (open && !lastOpen) {
    setDraft(character)
    setLastOpen(true)
  } else if (!open && lastOpen) {
    setLastOpen(false)
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (!draft.name.trim()) return
    onSave({ ...draft, name: draft.name.trim(), world: draft.world.trim() })
    onClose()
  }
  return (
    <Dialog open={open} onClose={onClose} title={t('char.editDetails')}>
      <form id="edit-details" className="form-grid" onSubmit={submit}>
        <div className="field">
          <label className="field-label" htmlFor="e-name">
            {t('char.name')}
          </label>
          <input id="e-name" className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-world">
            {t('char.world')}
          </label>
          <Combobox id="e-world" value={draft.world} onChange={(world) => setDraft({ ...draft, world })} options={worlds} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-voc">
            {t('char.vocation')}
          </label>
          <input id="e-voc" className="input" value={draft.vocation} onChange={(e) => setDraft({ ...draft, vocation: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-level">
            {t('char.level')}
          </label>
          <input
            id="e-level"
            className="input num"
            type="number"
            min={1}
            value={draft.level ?? ''}
            onChange={(e) => setDraft({ ...draft, level: e.target.value ? Number(e.target.value) : null })}
          />
        </div>
        <div className="field">
          <span className="field-label">{t('char.sex')}</span>
          <Segmented
            label={t('char.sex')}
            value={draft.sex}
            onChange={(sex) => setDraft({ ...draft, sex })}
            options={[
              { value: 'male', label: t('char.male') },
              { value: 'female', label: t('char.female') },
            ]}
          />
        </div>
      </form>
      <div className="row gap-8" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button type="submit" form="edit-details" className="btn btn-primary">
          {t('common.save')}
        </button>
      </div>
    </Dialog>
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

