import { z } from 'zod'
import { externalSharePath } from '../external-slides/share-path'
import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from './handle'
import { sharePath } from './path'

export const listedSourceSchema = z.union([
  z.object({ deploymentId: z.string(), coverPath: z.string().nullable() }),
  z.object({
    deploymentId: z.null(),
    coverPath: z.null(),
    externalUrl: z.string(),
  }),
])

export type ListedSource = z.infer<typeof listedSourceSchema>

export function listedSlidePath(
  deck: ListedSource & { handle: Handle; slug: DeckSlug },
) {
  return deck.deploymentId === null
    ? externalSharePath(deck.handle, deck.externalUrl)
    : sharePath(deck.handle, deck.slug)
}
