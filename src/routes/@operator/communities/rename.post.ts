import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../operator/handler-shared-routes'
import { communityOf, handleOf } from '../../../communities/operator-routes'
import { renameHandle } from '../../../handles/store'
import { communityOwner } from '../../../communities/store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const community = await communityOf(c.env.DB, form.community)
  if (!community) return c.redirect(done('community_not_found'), 303)
  const to = handleOf(form.to)
  if (to === null) return c.redirect(done('community_handle_invalid'), 303)
  const result = await renameHandle(c.env.DB, {
    owner: communityOwner(community.id),
    to,
    now: now(),
  })
  const message = {
    renamed: 'community_renamed',
    taken: 'community_handle_taken',
    held: 'community_handle_held',
    no_handle: 'community_not_found',
  } as const
  return c.redirect(done(message[result]), 303)
})
