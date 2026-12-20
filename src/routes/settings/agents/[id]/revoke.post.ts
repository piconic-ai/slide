import { routeOf } from '@/zero/shared'
import { privateAccessPage } from '../../../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../../../auth/owner-middleware'
import { revokeConnection } from '../../../../mcp/connections-store'

export default defineHandler({ param: z.object({ id: z.string() }) })(
  csrf(),
  async (c, { param }) => {
    const owner = await currentOwner(c)
    if (!owner) return privateAccessPage(c, 'sign-in')
    await revokeConnection(
      c.env.DB,
      owner.userId,
      param.id,
      Math.floor(Date.now() / 1000),
    )
    return c.redirect(routeOf('GET /settings') + '#agents', 303)
  },
)
