import type { ExternalEnv } from '../../../../communities/external-talk-shared-routes'
import { currentOwner } from '../../../../auth/owner-middleware'
import { communityIdOf } from '../../../../communities/edit-shared-routes'
import { findCommunity } from '../../../../communities/page-store'
import { communityRole } from '../../../../communities/role-store'

export default (async (c, next) => {
  const id = communityIdOf(c.req.param('id'))
  if (id === null) return c.notFound()
  const owner = await currentOwner(c)
  if (!owner || !(await communityRole(c.env.DB, id, owner.userId)))
    return c.notFound()
  const community = await findCommunity(c.env.DB, id)
  if (!community) return c.notFound()
  c.set('editor', { owner, community })
  return next()
}) satisfies import('hono').MiddlewareHandler<ExternalEnv>
