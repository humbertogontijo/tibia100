import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { CharacterView } from '../components/CharacterView'
import { IconCompare, IconEdit, IconMore, IconShare, IconTrash } from '../components/icons'
import { Combobox, Dialog, Menu, Segmented, useToast } from '../components/ui'
import { useCatalogState } from '../data/CatalogProvider'
import {
  deleteCharacter,
  saveCharacter,
  useCharacter,
  useCharacters,
  type Character,
} from '../data/characters'
import { normalizeName } from '../data/lookup'
import { decodeShare, shareLink } from '../lib/share'

export function CharacterPage() {
  const { id } = useParams()
  const character = useCharacter(id)
  const { catalog } = useCatalogState()
  const navigate = useNavigate()
  const toast = useToast()
  const [dialog, setDialog] = useState<'share' | 'edit' | 'delete' | null>(null)

  if (!character) {
    return (
      <div className="empty card">
        <h3>Character not found</h3>
        <p>It may have been deleted, or it was saved in a different browser.</p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          Back to your characters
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
              <span className="grow">This character was shared with you, so it's read-only. Its owner can send you a fresh link.</span>
            </div>
          ) : undefined
        }
        headerActions={
          <>
            <Link to={`/compare?a=${character.id}`} className="btn">
              <IconCompare /> Compare
            </Link>
            {editable && (
              <button type="button" className="btn" onClick={() => setDialog('share')}>
                <IconShare /> Share
              </button>
            )}
            <Menu
              trigger={(toggle) => (
                <button type="button" className="btn btn-icon" aria-label="More actions" onClick={toggle}>
                  <IconMore />
                </button>
              )}
            >
              {editable && (
                <button type="button" role="menuitem" onClick={() => setDialog('edit')}>
                  <IconEdit /> Edit details
                </button>
              )}
              <button type="button" role="menuitem" className="danger" onClick={() => setDialog('delete')}>
                <IconTrash /> {editable ? 'Delete character' : 'Remove from my list'}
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
          toast('Details saved')
        }}
      />
      <Dialog
        open={dialog === 'delete'}
        onClose={() => setDialog(null)}
        title={`Delete ${character.name}?`}
        subtitle="This removes it from this browser. Download a backup first if you might want it back."
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDialog(null)}>
              Keep it
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                deleteCharacter(character.id)
                toast(`${character.name} deleted`, { label: 'Undo', run: () => saveCharacter(character) })
                navigate('/')
              }}
            >
              <IconTrash /> Delete
            </button>
          </>
        }
      >
        <p className="muted">
          {character.achievement.length} achievements, {character.bosstiary.length} bosses and{' '}
          {Object.keys(character.outfit).length} outfits will be removed.
        </p>
      </Dialog>
    </>
  )
}

/** `/s#<payload>`: a character someone shared. View it, then save it to compare. */
export function SharedCharacterPage() {
  const { hash } = useLocation()
  const { catalog } = useCatalogState()
  const characters = useCharacters()
  const navigate = useNavigate()
  const toast = useToast()
  const [shared] = useState(() => decodeShare(hash))

  if (!shared) {
    return (
      <div className="empty card">
        <h3>This share link is broken</h3>
        <p>It may have been cut off when it was copied. Ask for the link again.</p>
        <Link to="/" className="btn" style={{ marginTop: 14 }}>
          Go home
        </Link>
      </div>
    )
  }
  if (!catalog) return <PageSkeleton />

  const existing = characters.find(
    (c) => c.source.kind === 'shared' && normalizeName(c.name) === normalizeName(shared.name),
  )

  function save() {
    const c = existing ? { ...shared!, id: existing.id, createdAt: existing.createdAt } : shared!
    saveCharacter(c)
    toast(existing ? `${c.name} updated` : `${c.name} saved to your list`)
    return c
  }

  return (
    <CharacterView
      catalog={catalog}
      character={shared}
      editable={false}
      banner={
        <div className="banner banner-accent" style={{ marginBottom: 20 }}>
          <span className="grow">
            <b>{shared.name}</b> was shared with you. Save it to compare with your own characters.
          </span>
          <button type="button" className="btn btn-sm" onClick={() => navigate(`/c/${save().id}`)}>
            {existing ? 'Update saved copy' : 'Save'}
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => navigate(`/compare?b=${save().id}`)}>
            Compare with mine
          </button>
        </div>
      }
    />
  )
}

function ShareDialog({ open, onClose, character }: { open: boolean; onClose: () => void; character: Character }) {
  const toast = useToast()
  const link = open ? shareLink(character) : ''
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Share ${character.name}`}
      subtitle="Anyone with this link can view this character and compare it with theirs. The data is inside the link itself, so nothing is uploaded."
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link)
                toast('Link copied')
              } catch {
                toast('Copy failed. Select the link and copy it manually.')
              }
            }}
          >
            Copy link
          </button>
        </>
      }
    >
      <textarea className="textarea" readOnly rows={3} value={link} onFocus={(e) => e.currentTarget.select()} style={{ fontFamily: 'var(--mono)', fontSize: 12 }} />
      <p className="muted small" style={{ marginTop: 8 }}>
        The link is a snapshot. If you update {character.name}, share a new link.
      </p>
    </Dialog>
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
    <Dialog open={open} onClose={onClose} title="Edit details">
      <form id="edit-details" className="form-grid" onSubmit={submit}>
        <div className="field">
          <label className="field-label" htmlFor="e-name">
            Name
          </label>
          <input id="e-name" className="input" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-world">
            World
          </label>
          <Combobox id="e-world" value={draft.world} onChange={(world) => setDraft({ ...draft, world })} options={worlds} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-voc">
            Vocation
          </label>
          <input id="e-voc" className="input" value={draft.vocation} onChange={(e) => setDraft({ ...draft, vocation: e.target.value })} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="e-level">
            Level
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
          <span className="field-label">Sex</span>
          <Segmented
            label="Sex"
            value={draft.sex}
            onChange={(sex) => setDraft({ ...draft, sex })}
            options={[
              { value: 'male', label: 'Male' },
              { value: 'female', label: 'Female' },
            ]}
          />
        </div>
      </form>
      <div className="row gap-8" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" form="edit-details" className="btn btn-primary">
          Save
        </button>
      </div>
    </Dialog>
  )
}

export function PageSkeleton() {
  return (
    <div className="stack gap-16" aria-busy="true" aria-label="Loading">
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

