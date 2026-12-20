import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../operator/handler-shared-routes'
import { parseSuspensionTarget } from '../../../operator/suspension-target'
import { findAccount } from '../../../operator/store'
import { checkRemovalReason } from '../../../profile/picture-removal'
import { removePictureAsOperator } from '../../../profile/picture-removal-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const handle =
    typeof form.target === 'string'
      ? parseSuspensionTarget(form.target, c.env.PUBLIC_ORIGIN)
      : null
  if (!handle) return c.redirect(done('invalid_target'), 303)
  const reason = checkRemovalReason(form.reason)
  if (reason.kind === 'invalid') return c.redirect(done('invalid_reason'), 303)
  const userId = await findAccount(c.env.DB, handle)
  if (!userId) return c.redirect(done('not_found'), 303)
  const result = await removePictureAsOperator(
    { database: c.env.DB, bucket: c.env.UPLOADS },
    {
      userId,
      operator: c.get('operator').email,
      reason: reason.reason,
      now: now(),
    },
  )
  return c.redirect(
    done(result === 'removed' ? 'picture_removed' : 'no_picture'),
    303,
  )
})
