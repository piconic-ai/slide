import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { profilePath } from '../../../../../share/path'
import { removeCommunityAdmin } from '../../../../../communities/admin-store'
import {
  communityPathSchema,
  adminRequest,
  AppEnv,
  communityIdOf,
  notFound,
  backToEdit,
} from '../../../../../communities/edit-shared-routes'

const adminPathSchema = communityPathSchema.extend({ user: z.string() })

/**
 * Takes an admin off (F30-AC27): another admin, or oneself, who then goes
 * to the community's page. The last admin stays, and is told why
 * (F30-AC28).
 */
export default defineHandler({ param: adminPathSchema })(
  csrf(),
  async (c, { param }) => {
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked) return notFound(c)
    const userId = param.user
    const result = await removeCommunityAdmin(c.env.DB, {
      communityId: asked.community.id,
      userId,
    })
    if (result === 'removed' && userId === asked.owner.userId)
      return c.redirect(profilePath(asked.community.handle), 303)
    return c.redirect(
      backToEdit(
        asked.community,
        result === 'last' ? 'admin-last' : 'admin-removed',
      ),
      303,
    )
  },
)
