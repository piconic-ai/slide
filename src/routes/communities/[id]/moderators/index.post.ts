import { csrf } from 'hono/csrf'
import { isUserId } from '../../../../profile/face'
import { handleSchema } from '../../../../share/handle'
import { appointModerator } from '../../../../communities/moderator-store'
import {
  defineHandler,
  ModeratorEnv,
  mutationResult,
} from '../../../../communities/moderator-shared-routes'

export default defineHandler(csrf(), async (c) => {
  const admin = c.get('admin')
  const { userId, handle } = await c.req.parseBody({ all: true })
  const selected = handleSchema.safeParse(handle)
  if (!selected.success || typeof userId !== 'string' || !isUserId(userId))
    return mutationResult(c, 'moderator-unknown')
  const notice = await appointModerator(c.env.DB, {
    adminId: admin.owner.userId,
    communityId: admin.community.id,
    userId,
    handle: selected.data,
    now: Math.floor(Date.now() / 1000),
  })
  return mutationResult(c, notice)
})
