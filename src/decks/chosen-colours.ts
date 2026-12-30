import { z } from 'zod'
import { coloursOf, SLIDE_COLOURS, type SlideColours } from './slide-colours'

/**
 * The colour an author chose, as the database keeps it, and null when they chose
 * none. A name that is no colour any more is no choice either.
 */
export const chosenColoursSchema = z
  .string()
  .nullable()
  .transform((kept) => SLIDE_COLOURS.find((name) => name === kept) ?? null)

/** The colour of a deck kept here: what its author chose, or else its own. */
export const deckColours = (
  deck: Readonly<{ id: string; colours: string | null }>,
): SlideColours => chosenColoursSchema.parse(deck.colours) ?? coloursOf(deck.id)
