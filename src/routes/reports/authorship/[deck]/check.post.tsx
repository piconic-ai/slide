import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { checkAuthorship } from '../../../../reports/authorship-check-api'
import { checkOutcomePath } from '../../../../reports/authorship-paths'
import {
  deckPathSchema,
  claimantOf,
} from '../../../../reports/authorship-shared-routes'

export default defineHandler({ param: deckPathSchema })(
  csrf(),
  async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    const outcome = await checkAuthorship(c.env, who.deck, who.claimant)
    return c.redirect(checkOutcomePath(who.deck, outcome), 303)
  },
)
