/**
 * A collection (kind 36103), for someone else to save a copy. Links only. `content` is the
 * collection as `collectionPayload` writes it (JSON); `d` is the collection's id on the sharing
 * device, so sharing it again replaces the earlier one.
 */
import { collectionFromPayload, collectionPayload, type Collection } from '../../data/collections'
import { KIND, seconds, type ShareCodec } from '../event'

export type SharedCollection = Omit<Collection, 'id' | 'updatedAt'>

export const collectionCodec: ShareCodec<Collection | SharedCollection> = {
  kind: KIND.collection,
  toEvent(c, nowMs) {
    return {
      kind: KIND.collection,
      created_at: seconds(nowMs),
      tags: [
        ['d', `collection:${'id' in c ? c.id : c.name}`],
        ['alt', `Tibia100 collection: ${c.name}`],
      ],
      content: JSON.stringify(collectionPayload({ ...c, id: '', updatedAt: '' })),
    }
  },
  fromEvent(e) {
    if (e.kind !== KIND.collection) return null
    try {
      return collectionFromPayload(JSON.parse(e.content))
    } catch {
      return null
    }
  },
}
