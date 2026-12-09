/**
 * Old character planner links. The charm planner and the Fragment Workshop are Tools now (under the
 * Tools page's character picker), and Echo Wardens are a tab of the map.
 */
import { Navigate, useParams } from 'react-router-dom'

/** Where an old planner (`/c/<id>/build/<planner>`, or older `/c/<id>/<planner>`) lives now. */
export function plannerHref(id: string, planner: string | undefined): string {
  if (planner === 'echoes') return `/tools/map?ch=${encodeURIComponent(id)}&tab=echo`
  return `/tools/${planner === 'workshop' ? 'workshop' : 'charms'}?ch=${encodeURIComponent(id)}`
}

/** `/c/<id>/build[/<planner>]`. */
export function CharacterBuildRedirect() {
  const { id, planner } = useParams()
  return <Navigate to={plannerHref(id ?? '', planner)} replace />
}

/** Old /c/<id>/<tool> links: the planners moved to Tools; screenshot reading is in edit mode. */
export function OldCharacterToolRedirect() {
  const { id, tool } = useParams()
  if (tool === 'charms' || tool === 'echoes' || tool === 'workshop') return <Navigate to={plannerHref(id ?? '', tool)} replace />
  return <Navigate to={`/c/${id}${tool === 'scan' ? '?tab=charm' : ''}`} replace />
}
