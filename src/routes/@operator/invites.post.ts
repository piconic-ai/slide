import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../operator/handler-shared-routes'
import { normalizeAddress } from '../../mail/address'
import { addInvite } from '../../auth/invites-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const email = normalizeAddress(form.email)
  if (!email) return c.redirect(done('invalid_email'), 303)
  await addInvite(c.env.DB, {
    email,
    invitedBy: c.get('operator').email,
    now: now(),
  })
  return c.redirect(done('invited'), 303)
})
