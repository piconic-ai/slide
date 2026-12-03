import type { PublicDeck } from './store'

/** How many decks the top page lists under recently published. */
export const RECENT_DECKS_SHOWN = 8

/** How many decks a profile lists until lists get pages of their own. */
export const PROFILE_DECKS_SHOWN = 100

/** A deck is named by its title, or by its ID before it has one. */
export const deckName = (deck: Pick<PublicDeck, 'slug' | 'title'>) =>
  deck.title ?? deck.slug
