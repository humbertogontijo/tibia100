import { creatureDisplayNameToSlug } from '@tibia100/shared/creatureSlug'

export { achievementSlugForStorage } from './achievementSlug'

export function creatureSlugFromWiki(j: {
  bestiaryname?: string | null
  actualname?: string | null
  name?: string | null
}): string {
  const displayName = String(j.name ?? j.actualname ?? '').trim()
  if (!displayName) return ''
  return creatureDisplayNameToSlug(displayName)
}
