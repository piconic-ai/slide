import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { editFormOf } from '../../../communities/edit-form'
import { deleteCommunity } from '../../../communities/admin-store'
import {
  communityPathSchema,
  adminRequest,
  AppEnv,
  communityIdOf,
  notFound,
  editPage,
} from '../../../communities/edit-shared-routes'

/**
 * Deletes the community (F30-AC32, F30-AC71) once its handle is typed: the
 * page enables "delete" only then, and the service checks it again.
 */
export default defineHandler({ param: communityPathSchema })(
  csrf(),
  async (c, { param }) => {
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked) return notFound(c)
    const confirm = (await c.req.parseBody()).confirm
    if (
      typeof confirm !== 'string' ||
      confirm.trim() !== asked.community.handle
    )
      return editPage(
        c,
        {
          community: asked.community,
          viewer: asked.owner.userId,
          form: editFormOf(asked.community),
          notice: 'delete-mismatch',
        },
        400,
      )
    await deleteCommunity(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      { communityId: asked.community.id, now: Math.floor(Date.now() / 1000) },
    )
    return c.redirect(routeOf('GET /settings'), 303)
  },
)
