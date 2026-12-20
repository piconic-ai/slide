import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../operator/handler-shared-routes'
import { communityOf, handleOf } from '../../../communities/operator-routes'
import { deleteCommunity } from '../../../communities/admin-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const community = await communityOf(c.env.DB, form.community)
  if (!community) return c.redirect(done('community_not_found'), 303)
  if (handleOf(form.confirm) !== community.handle)
    return c.redirect(done('community_confirm_mismatch'), 303)
  await deleteCommunity(
    { database: c.env.DB, bucket: c.env.UPLOADS },
    { communityId: community.id, now: now() },
  )
  return c.redirect(done('community_deleted'), 303)
})
