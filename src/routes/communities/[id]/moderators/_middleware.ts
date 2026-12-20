import type { ModeratorEnv } from '../../../../communities/moderator-shared-routes'
import {
  adminRequest,
  communityIdOf,
} from '../../../../communities/edit-shared-routes'

export default (async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const admin = await adminRequest(c, communityIdOf(c.req.param('id')))
  if (!admin) return c.notFound()
  c.set('admin', admin)
  return next()
}) satisfies import('hono').MiddlewareHandler<ModeratorEnv>
