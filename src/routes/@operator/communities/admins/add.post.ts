import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../../operator/handler-shared-routes'
import { communityOf, handleOf } from '../../../../communities/operator-routes'
import { addCommunityAdmin } from '../../../../communities/admin-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const community = await communityOf(c.env.DB, form.community)
  if (!community) return c.redirect(done('community_not_found'), 303)
  const person = handleOf(form.person)
  const result =
    person === null
      ? 'no_person'
      : await addCommunityAdmin(c.env.DB, {
          communityId: community.id,
          handle: person,
          now: now(),
        })
  const message = {
    added: 'community_admin_added',
    already: 'community_admin_already',
    no_person: 'community_person_unknown',
  } as const
  return c.redirect(done(message[result]), 303)
})
