import { localDeckIdentity } from './linked-deck-url'
import type { EventTalk } from '../links/link-page-store'
import { normalizedUrlOf } from '../links/normalize'
import { sharePath } from '../share/path'
import type { MeetingTalk } from './external-talk-store'

type RelatedListing = Pick<
  MeetingTalk,
  'id' | 'url' | 'title' | 'presenter' | 'linkedDeckId'
>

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
  const sourcePaths = new Set([sourceKey])
  const nativeUrls = new Set<string>()
  for (const talk of rowsShown) {
    const path = localDeckIdentity(talk.url, publicOrigin)?.path
    const urlKey = normalizedUrlOf(talk.url)
    const key = path ?? urlKey
    const current = key === sourceKey || urlKey === sourceKey
    const deck = talk.linkedDeckId && linked.get(talk.linkedDeckId)
    if (deck) {
      const deckPath = sharePath(deck.handle, deck.slug)
      if (current) sourcePaths.add(deckPath)
      nativeUrls.add(key)
      decks.set(deckPath, deck)
    } else if (!talk.linkedDeckId && !current && !listing.has(key)) {
      listing.set(key, talk)
    }
  }
  for (const path of decks.keys()) {
    nativeUrls.add(path)
    if (sourcePaths.has(path)) decks.delete(path)
  }
  for (const key of nativeUrls) listing.delete(key)
  return { decks: [...decks.values()], external: [...listing.values()] }
}
