import {
  defineHandler,
  sameOrigin,
  done,
  now,
  hideMessage,
} from '../../operator/handler-shared-routes'
import { parseTakedownTarget } from '../../operator/target'
import { findDeck } from '../../operator/store'
import { applyOperatorCommand } from '../../publication/takedown-store'

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const target =
    typeof form.target === 'string'
      ? parseTakedownTarget(form.target, c.env.PUBLIC_ORIGIN)
      : null
  if (!target) return c.redirect(done('invalid_target'), 303)
  const deckId = await findDeck(c.env.DB, target)
  if (!deckId) return c.redirect(done('not_found'), 303)
  const result = await applyOperatorCommand(c.env.DB, {
    deckId,
    command: {
      kind: 'hide',
      reason: typeof form.reason === 'string' ? form.reason : '',
      operator: c.get('operator').email,
    },
    now: now(),
  })
  return c.redirect(done(hideMessage[result.kind]), 303)
})
