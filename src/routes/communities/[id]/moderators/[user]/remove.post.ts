import { z } from 'zod'
import { csrf } from 'hono/csrf'
import { removeModerator } from '../../../../../communities/moderator-store'
import {
  defineHandler,
  ModeratorEnv,
  mutationResult,
} from '../../../../../communities/moderator-shared-routes'

export default defineHandler({ param: z.object({ user: z.string() }) })(
  csrf(),
  async (c, { param }) => {
    const admin = c.get('admin')
    const notice = await removeModerator(c.env.DB, {
      adminId: admin.owner.userId,
      communityId: admin.community.id,
      userId: param.user,
    })
    return mutationResult(c, notice)
  },
)
