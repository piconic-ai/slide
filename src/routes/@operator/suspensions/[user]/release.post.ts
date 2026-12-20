import {
  defineHandler,
  sameOrigin,
  now,
  hideMessage,
} from '../../../../operator/handler-shared-routes'
import { z } from 'zod'
import { applySuspensionCommand } from '../../../../publication/suspension-store'

const suspensionReleaseMessage = {
  ...hideMessage,
  applied: 'suspension_released',
} as const

export default defineHandler({ param: z.object({ user: z.string() }) })(
  sameOrigin,
  async (c, { param }) => {
    const userId = param.user
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId))
      return c.redirect('/?result=not_found', 303)
    const result = await applySuspensionCommand(c.env.DB, {
      userId,
      command: { kind: 'release' },
      now: now(),
    })
    return c.redirect(`/?result=${suspensionReleaseMessage[result.kind]}`, 303)
  },
)
