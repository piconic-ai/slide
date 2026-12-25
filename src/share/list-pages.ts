/** How many decks a profile lists until lists get pages of their own. */
export const PROFILE_DECKS_SHOWN = 100

/** A deck is named by its title, or by its ID before it has one. */
export const deckName = (
  deck: Readonly<{ slug: string; title: string | null }>,
) => deck.title ?? deck.slug
