import {
  defineHandler,
  sameOrigin,
  done,
} from '../../../../operator/handler-shared-routes'
import { communityOf, handleOf } from '../../../../communities/operator-routes'
import {
  findPersonByHandle,
  removeCommunityAdmin,
} from '../../../../communities/admin-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const community = await communityOf(c.env.DB, form.community)
  if (!community) return c.redirect(done('community_not_found'), 303)
  const person = handleOf(form.person)
  const userId =
    person === null ? null : await findPersonByHandle(c.env.DB, person)
  if (userId === null) return c.redirect(done('community_person_unknown'), 303)
  const result = await removeCommunityAdmin(c.env.DB, {
    communityId: community.id,
    userId,
  })
  const message = {
    removed: 'community_admin_removed',
    last: 'community_admin_last',
    not_admin: 'community_person_unknown',
  } as const
  return c.redirect(done(message[result]), 303)
})
