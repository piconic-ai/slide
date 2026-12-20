import type { Context } from 'hono'
import { z } from 'zod'
import { currentOwner } from '../auth/owner-middleware'
import { deckIdSchema } from '../decks/deck-id'
import { ownershipDisputePath } from '../external-slides/notice'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { authorshipSignInBody, authorshipTitle } from './authorship-page'

export const deckPathSchema = z.object({ deck: z.string() })

export const now = () => Math.floor(Date.now() / 1000)

/** The deck and the signed-in claimant, or the answer that stops here. */
export async function claimantOf(
  c: Context<{ Bindings: Env }>,
  deckId: string,
) {
  const deck = deckIdSchema.safeParse(deckId)
  if (!deck.success) return { stop: c.notFound() } as const
  const owner = await currentOwner(c)
  if (!owner) {
    const lang = langOf(c)
    return {
      stop: await privatePage(
        c,
        authorshipTitle(lang),
        authorshipSignInBody(ownershipDisputePath(deck.data), lang),
        401,
        'narrow',
      ),
    } as const
  }
  return {
    deck: deck.data,
    claimant: owner.userId,
    page: ownershipDisputePath(deck.data),
  } as const
}
