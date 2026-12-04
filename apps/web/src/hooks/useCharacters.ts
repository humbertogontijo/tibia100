import { useSyncExternalStore } from 'react'
import { listCharacters, subscribeCharacters } from '../lib/characterStore'

export function useCharacters() {
  return useSyncExternalStore(subscribeCharacters, listCharacters, () => [])
}