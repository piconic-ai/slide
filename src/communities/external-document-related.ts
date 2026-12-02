import { localDeckIdentity } from './linked-deck-url'
import type { EventTalk } from '../links/link-page-store'
import { normalizedUrlOf } from '../links/normalize'
import { sharePath } from '../share/path'
import type { MeetingTalk } from './external-talk-store'

type RelatedListing = Pick<MeetingTalk, 'id' | 'url' | 'title' | 'linkedDeckId'>

export function uniqueRelatedDocuments({
  native,
  rowsShown,
  linked,
  sourceKey,
  publicOrigin,
}: {
  native: readonly EventTalk[]
  rowsShown: readonly RelatedListing[]
  linked: ReadonlyMap<string, EventTalk>
  sourceKey: string
  publicOrigin: string
}) {
  const decks = new Map(
    native.map((deck) => [sharePath(deck.handle, deck.slug), deck]),
  )
  const listing = new Map<string, RelatedListing>()
  const sourcePaths = new Set<string>()
  const nativeUrls = new Set<string>()
  for (const talk of rowsShown) {
    const path = localDeckIdentity(talk.url, publicOrigin)?.path
    const urlKey = normalizedUrlOf(talk.url)
    const key = path ?? urlKey
    const current = key === sourceKey || urlKey === sourceKey
    const deck = talk.linkedDeckId && linked.get(talk.linkedDeckId)
    if (deck) {
      if (current) sourcePaths.add(sharePath(deck.handle, deck.slug))
      nativeUrls.add(key)
      decks.set(sharePath(deck.handle, deck.slug), deck)
    } else if (!talk.linkedDeckId && !current && !listing.has(key)) {
      listing.set(key, talk)
    }
  }
  for (const path of decks.keys()) {
    nativeUrls.add(path)
    if (path === sourceKey || sourcePaths.has(path)) decks.delete(path)
  }
  for (const key of nativeUrls) listing.delete(key)
  return { decks: [...decks.values()], external: [...listing.values()] }
}
