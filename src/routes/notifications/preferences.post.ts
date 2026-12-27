import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { currentOwner } from '../../auth/owner-middleware'
import { formOnly } from '../../site/form-only-middleware'
import { DELIVERED_KINDS } from '../../notifications/notification'
import { setReceive } from '../../notifications/store'

const preferenceSchema = z.object({
  kind: z.enum(DELIVERED_KINDS),
  receive: z.enum(['1', '0']),
})

export default defineHandler({
  response: z.strictObject({ receive: z.boolean() }),
})(formOnly, csrf(), async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const wantsJson = c.req
    .header('Accept')
    ?.split(',')
    .some((type) => type.trim() === 'application/json')
  const owner = await currentOwner(c)
  if (!owner) {
    if (wantsJson)
      throw new HTTPException(401, {
        res: c.json({ error: 'unauthorized' }, 401),
      })
    return c.redirect(routeOf('GET /settings/notifications'), 303)
  }
  const preference = preferenceSchema.safeParse(
    await c.req.parseBody({ all: true }),
  )
  if (preference.success) {
    const { kind, receive } = preference.data
    await setReceive(c.env.DB, owner.userId, kind, receive === '1')
    if (wantsJson) return { receive: receive === '1' }
  } else if (wantsJson) {
    throw new HTTPException(400, {
      res: c.json({ error: 'invalid_preference' }, 400),
    })
  }
  return c.redirect(routeOf('GET /settings/notifications'), 303)
})
