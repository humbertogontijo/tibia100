import { useSyncExternalStore } from 'react'
import { listCharacters, subscribeCharacters, type LocalCharacter } from '../lib/characterStore'

/** Stable empty snapshot — a fresh `[]` each call triggers React #185. */
const EMPTY: LocalCharacter[] = []

export function useCharacters() {
  return useSyncExternalStore(subscribeCharacters, listCharacters, () => EMPTY)
}