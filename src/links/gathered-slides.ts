import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { listedSlidePath, type ListedSource } from '../share/listed-source'
import { newestFirst } from './gather'

type GatheredDeck = Readonly<{
  handle: Handle
  slug: DeckSlug
  publishedAt: number
}> &
  ListedSource

/**
 * The slides of a gathering, in the order its page lists them: those of
 * authors here, the newest first, then those a community listed from other
 * sites, in the order they were added. A slide an author both linked and has
 * listed by a community stands once; a listing whose author's slide the reader
 * may not see (it is not in `linked`) does not stand at all.
 */
export function gatheredSlides<
  Deck extends GatheredDeck,
  Linked extends GatheredDeck,
  Talk extends Readonly<{ linkedDeckId: string | null }>,
>(
  decks: readonly Deck[],
  talks: readonly Talk[],
  linked: ReadonlyMap<string, Linked>,
): Readonly<{ decks: readonly (Deck | Linked)[]; talks: readonly Talk[] }> {
  const byPath = new Map<string, Deck | Linked>(
    decks.map((deck) => [listedSlidePath(deck), deck]),
  )
  for (const { linkedDeckId } of talks) {
    const deck = linkedDeckId === null ? undefined : linked.get(linkedDeckId)
    if (deck && !byPath.has(listedSlidePath(deck)))
      byPath.set(listedSlidePath(deck), deck)
  }
  return {
    decks: [...byPath.values()].sort(newestFirst),
    talks: talks.filter(({ linkedDeckId }) => linkedDeckId === null),
  }
}
