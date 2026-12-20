import {
  defineHandler,
  sameOrigin,
  done,
} from '../../../operator/handler-shared-routes'
import { normalizeAddress } from '../../../mail/address'
import { removeInvite } from '../../../auth/invites-store'

// The address travels in the body, not the path, so no log keeps it.
export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const email = normalizeAddress(form.email)
  if (!email) return c.redirect(done('invalid_email'), 303)
  await removeInvite(c.env.DB, email)
  return c.redirect(done('invite_removed'), 303)
})
