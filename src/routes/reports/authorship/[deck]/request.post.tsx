import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requestOperatorCheck } from '../../../../reports/authorship-store'
import {
  deckPathSchema,
  claimantOf,
  now,
} from '../../../../reports/authorship-shared-routes'

export default defineHandler({ param: deckPathSchema })(
  csrf(),
  async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    await requestOperatorCheck(c.env.DB, who.deck, who.claimant, now())
    return c.redirect(who.page, 303)
  },
)
