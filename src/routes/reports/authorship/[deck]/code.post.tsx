import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { issueAuthorshipCode } from '../../../../reports/authorship-store'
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
    const claim = await issueAuthorshipCode(
      c.env.DB,
      who.deck,
      who.claimant,
      now(),
    )
    if (!claim) return c.notFound()
    return c.redirect(who.page, 303)
  },
)
