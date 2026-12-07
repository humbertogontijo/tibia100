import { useEffect, useState } from 'react'
import { getResource, type CharacterData } from '@tibia100/tibia-observer'
import { observerSend } from './engine'

/** Characters on the linked Tibia account(s); empty until Observer is linked. */
export function useObserverCharacters(linked: boolean): CharacterData[] {
  const [list, setList] = useState<CharacterData[]>([])
  useEffect(() => {
    if (!linked) {
      setList([])
      return
    }
    let alive = true
    getResource(observerSend, 'characters').then(
      (c) => alive && setList(c ?? []),
      () => {},
    )
    return () => {
      alive = false
    }
  }, [linked])
  return list
}
