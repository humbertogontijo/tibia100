export type LocalCharacter = {
  id: string
  name: string
  world?: string
  vocation?: string
  level?: number
  sex?: string
  achievementIds: string[]
  bestiarySlugs: string[]
  bosstiarySlugs: string[]
  questKeys: string[]
  outfitSlugs: string[]
  mountIds: string[]
  updatedAt: string
}

export function emptyCharacter(partial: Pick<LocalCharacter, 'id' | 'name'> & Partial<LocalCharacter>): LocalCharacter {
  return {
    achievementIds: [],
    bestiarySlugs: [],
    bosstiarySlugs: [],
    questKeys: [],
    outfitSlugs: [],
    mountIds: [],
    updatedAt: new Date().toISOString(),
    ...partial,
  }
}