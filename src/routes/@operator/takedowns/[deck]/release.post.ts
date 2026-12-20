import {
  defineHandler,
  sameOrigin,
  done,
  now,
  hideMessage,
} from '../../../../operator/handler-shared-routes'
import { z } from 'zod'
import { deckIdSchema } from '../../../../decks/deck-id'
import { applyOperatorCommand } from '../../../../publication/takedown-store'

const releaseMessage = { ...hideMessage, applied: 'released' } as const

export default defineHandler({ param: z.object({ deck: z.string() }) })(
  sameOrigin,
  async (c, { param }) => {
    const deck = deckIdSchema.safeParse(param.deck)
    if (!deck.success) return c.redirect(done('not_found'), 303)
    const result = await applyOperatorCommand(c.env.DB, {
      deckId: deck.data,
      command: { kind: 'release' },
      now: now(),
    })
    return c.redirect(done(releaseMessage[result.kind]), 303)
  },
)
