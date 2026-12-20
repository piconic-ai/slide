import {
  defineHandler,
  sameOrigin,
  now,
  hideMessage,
} from '../../operator/handler-shared-routes'
import { applySuspensionCommand } from '../../publication/suspension-store'
import { findAccount } from '../../operator/store'
import { parseSuspensionTarget } from '../../operator/suspension-target'

const suspendMessage = { ...hideMessage, applied: 'suspended' } as const

export default defineHandler(sameOrigin, async (c) => {
  const form = await c.req.parseBody()
  const handle =
    typeof form.target === 'string'
      ? parseSuspensionTarget(form.target, c.env.PUBLIC_ORIGIN)
      : null
  if (!handle) return c.redirect('/?result=invalid_target', 303)
  const userId = await findAccount(c.env.DB, handle)
  if (!userId) return c.redirect('/?result=not_found', 303)
  const result = await applySuspensionCommand(c.env.DB, {
    userId,
    command: {
      kind: 'suspend',
      reason: typeof form.reason === 'string' ? form.reason : '',
      operator: c.get('operator').email,
    },
    now: now(),
  })
  return c.redirect(`/?result=${suspendMessage[result.kind]}`, 303)
})
