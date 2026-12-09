/**
 * Ways into the selected character (see `setActiveCharacter`): links that select one and open its
 * page.
 */
import type { ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { setActiveCharacter } from '../data/characters'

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
