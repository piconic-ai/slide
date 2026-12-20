import {
  defineHandler,
  sameOrigin,
  done,
  now,
} from '../../../operator/handler-shared-routes'
import { hideExternalTalk } from '../../../operator/store'

export default defineHandler(sameOrigin, async (c) => {
  const { talkId } = await c.req.parseBody()
  const id =
    typeof talkId === 'string' && /^[1-9][0-9]*$/u.test(talkId)
      ? Number(talkId)
      : NaN
  const hidden =
    Number.isSafeInteger(id) && (await hideExternalTalk(c.env.DB, id, now()))
  return c.redirect(done(hidden ? 'hidden' : 'external_not_found'), 303)
})
