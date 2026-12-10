/**
 * Item pictures: one atlas of every loot item's sprite from the game client (`public/items/`, built
 * by `scripts/item-atlas.py`), indexed by TibiaWiki's item name in lowercase. Loaded the first time a
 * loot grid asks for it.
 */
import { useEffect, useState } from 'react'
import { assetUrl } from '../lib/paths'

export type ItemAtlas = { size: number; cols: number; items: Record<string, number> }

export const ITEM_ATLAS_URL = assetUrl('items/atlas.webp')

let pending: Promise<ItemAtlas> | null = null
let loaded: ItemAtlas | null = null

function loadItemAtlas(): Promise<ItemAtlas> {
  pending ??= fetch(assetUrl('items/index.json'), { cache: 'no-cache' })
    .then((res) => {
      if (!res.ok) throw new Error(`items/index.json: HTTP ${res.status}`)
      return res.json() as Promise<ItemAtlas>
    })
    .then((a) => (loaded = a))
  pending.catch(() => {
    pending = null
  })
  return pending
}

/** The atlas index, once loaded (null until then, or if it fails). */
export function useItemAtlas(): ItemAtlas | null {
  const [atlas, setAtlas] = useState<ItemAtlas | null>(loaded)
  useEffect(() => {
    if (atlas) return
    let live = true
    loadItemAtlas()
      .then((a) => live && setAtlas(a))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [atlas])
  return atlas
}

/** An item's cell in the atlas, by its wiki name (a trailing "(…)" is dropped when needed). */
export function itemCell(atlas: ItemAtlas, name: string): number | undefined {
  const key = name.toLowerCase()
  return atlas.items[key] ?? atlas.items[key.replace(/\s*\([^)]*\)$/, '')]
}
