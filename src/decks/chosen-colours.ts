import { z } from 'zod'
import { SLIDE_COLOURS } from './slide-colours'

/**
 * The pair an author chose, as the database keeps it, and null when they chose
 * none. A name that is no pair any more is no choice either.
 */
export const chosenColoursSchema = z
  .string()
  .nullable()
  .transform((kept) => SLIDE_COLOURS.find((name) => name === kept) ?? null)
