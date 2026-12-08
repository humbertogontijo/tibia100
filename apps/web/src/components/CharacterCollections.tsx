/**
 * A character's collections at a glance: each one linked to it, closest to done first, with its
 * progress. Shown on the character's page and in the daily brief.
 */
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Catalog } from '../data/catalog'
import type { Character } from '../data/characters'
import { itemDone, itemProgress, newCollection, useCollections, type Collection } from '../data/collections'
import { ownedTitles } from '../lib/titles'
import { useT } from '../i18n'
import { IconArrowRight, IconCheck, IconCollection, IconPlus } from './icons'

function progress(catalog: Catalog, c: Character, coll: Collection, titles: Set<string>) {
  const items = coll.sections.flatMap((s) => s.items)
  let done = 0
  let sum = 0
  for (const i of items) {
    if (itemDone(catalog, c, i, titles)) done++
    sum += itemProgress(catalog, c, i, titles)
  }
  return { done, total: items.length, share: items.length ? sum / items.length : 0 }
}

export function CharacterCollections({
  catalog,
  character,
  max = 6,
  canCreate = false,
}: {
  catalog: Catalog
  character: Character
  max?: number
  /** Offer "New collection" (and an invitation when there are none). */
  canCreate?: boolean
}) {
  const t = useT()
  const navigate = useNavigate()
  const all = useCollections()
  const titles = useMemo(() => ownedTitles(catalog, character), [catalog, character])
  const linked = all.filter((c) => c.characterId === character.id)
  const mine = linked
    .map((c) => ({ c, ...progress(catalog, character, c, titles) }))
    .sort((a, b) => {
      const fa = a.total > 0 && a.done === a.total
      const fb = b.total > 0 && b.done === b.total
      return Number(fa) - Number(fb) || b.share - a.share
    })
  if (!mine.length && !canCreate) return null

  const create = () => {
    const c = newCollection(t('coll.untitled'), t('coll.firstSection'), character.id)
    navigate(`/collections/${c.id}`, { state: { edit: true } })
  }

  return (
    <section className="char-colls" aria-labelledby={`colls-${character.id}`}>
      <div className="char-colls-head">
        <h2 id={`colls-${character.id}`} className="section-title">
          <IconCollection /> {t('nav.collections')}
        </h2>
        <span className="row gap-8">
          {canCreate && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={create}>
              <IconPlus /> {t('coll.new')}
            </button>
          )}
          <Link to={`/collections?char=${character.id}`} className="btn btn-sm btn-ghost">
            {t('brief.allCollections')} <IconArrowRight />
          </Link>
        </span>
      </div>
      {mine.length === 0 ? (
        <p className="muted small">{t('coll.emptyChar', { name: character.name })}</p>
      ) : (
        <div className="char-colls-list">
          {mine.slice(0, max).map(({ c, done, total, share }) => {
            const full = total > 0 && done === total
            return (
              <Link key={c.id} to={`/collections/${c.id}`} className={`card char-coll${full ? ' full' : ''}`}>
                <span className="grow">
                  <b>{c.name}</b>
                  <span className={`coll-meter${full ? ' full' : ''}`} aria-hidden>
                    <span style={{ width: `${Math.round(share * 100)}%` }} />
                  </span>
                </span>
                <span className="small muted char-coll-count">
                  {full ? <IconCheck /> : null}
                  {total ? t('coll.done', { done, total }) : t('coll.noItemsYet')}
                </span>
              </Link>
            )
          })}
          {mine.length > max && (
            <Link to={`/collections?char=${character.id}`} className="card char-coll char-coll-more">
              +{mine.length - max}
            </Link>
          )}
        </div>
      )}
    </section>
  )
}
