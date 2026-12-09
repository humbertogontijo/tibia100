/**
 * The old `/map` page: the map is a tool now (`/tools/map`, see `pages/Tools.tsx`); links keep
 * their query (`?c=`, `?z=`, `?a=`, `?n=`, `?p=`, `?ch=`, `?tab=`).
 */
import { Navigate, useLocation } from 'react-router-dom'
import { MAP_PATH } from '../components/map/mapLinks'

export function MapPage() {
  const { search } = useLocation()
  return <Navigate to={`${MAP_PATH}${search}`} replace />
}
