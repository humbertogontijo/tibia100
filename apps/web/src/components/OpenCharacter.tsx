/**
 * Ways into the selected character (see `setActiveCharacter`): links that select one and open its
 * page, and the old addresses that named a character in the URL.
 */
import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { getCharacter, setActiveCharacter } from '../data/characters'

/** The character page: it shows the selected character. */
export const CHARACTER_PATH = '/character'

/** Selects a character and opens a page (the character page by default). */
export function useOpenCharacter() {
  const navigate = useNavigate()
  return (id: string, to: string = CHARACTER_PATH) => {
    setActiveCharacter(id)
    navigate(to)
  }
}

/** A link that selects `id` before following (a new tab gets the page with what's selected there). */
export function CharacterLink({
  id,
  to = CHARACTER_PATH,
  className,
  children,
  ...rest
}: {
  id: string
  to?: string
  className?: string
  children: ReactNode
  'aria-label'?: string
  role?: string
}) {
  return (
    <Link to={to} className={className} onClick={() => setActiveCharacter(id)} {...rest}>
      {children}
    </Link>
  )
}

/**
 * Old addresses with the character in them (`/c/:id`, `/c/:id/today`): select it, if saved here,
 * then go to `to` with the rest of the query.
 */
export function SelectCharacterRedirect({ to }: { to: string }) {
  const { id } = useParams()
  const { search } = useLocation()
  const found = id ? getCharacter(id) : undefined
  useEffect(() => {
    if (found) setActiveCharacter(found.id)
  }, [found])
  return <Navigate to={`${to}${search}`} replace />
}

/**
 * Pages whose links used to carry the character (`?char=`, `?ch=`): a saved one named there becomes
 * the selected character, and the parameter leaves the address.
 */
export function useAdoptCharacterParam(...names: string[]) {
  const [params, setParams] = useSearchParams()
  const named = names.find((n) => params.has(n))
  useEffect(() => {
    if (!named) return
    const id = params.get(named) ?? ''
    if (id && getCharacter(id)) setActiveCharacter(id)
    const next = new URLSearchParams(params)
    for (const n of names) next.delete(n)
    setParams(next, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [named])
}
