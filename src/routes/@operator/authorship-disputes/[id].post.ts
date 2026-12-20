import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../operator/handler-shared-routes'
import { z } from 'zod'
import { decideAuthorshipDispute } from '../../../operator/authorship-store'

export default defineHandler({ param: z.object({ id: z.string() }) })(
  sameOrigin,
  async (c, { param }) => {
    const { decision } = await c.req.parseBody()
    if (decision !== 'accepted' && decision !== 'rejected')
      return c.text('Bad request', 400)
    const changed = await decideAuthorshipDispute(
      c.env.DB,
      param.id,
      decision,
      now(),
    )
    return c.redirect(
      done(changed ? 'dispute_decided' : 'dispute_unavailable'),
      303,
    )
  },
)
