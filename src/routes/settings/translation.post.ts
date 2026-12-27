import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { setTranslationAllowed } from '../../translations/author-setting-store'
import { currentOwner } from '../../auth/owner-middleware'

const translationPreferenceSchema = z.object({ allowed: z.enum(['0', '1']) })

export default defineHandler({
  response: z.strictObject({ allowed: z.boolean() }),
})(csrf(), async (c) => {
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
    return c.redirect(routeOf('GET /settings/language'), 303)
  }
  const preference = translationPreferenceSchema.safeParse(
    await c.req.parseBody({ all: true }),
  )
  if (preference.success) {
    const allowed = preference.data.allowed === '1'
    await setTranslationAllowed(
      c.env.DB,
      owner.userId,
      allowed,
      Math.floor(Date.now() / 1000),
    )
    if (wantsJson) return { allowed }
  } else if (wantsJson) {
    throw new HTTPException(400, {
      res: c.json({ error: 'invalid_preference' }, 400),
    })
  }
  return c.redirect(routeOf('GET /settings/language'), 303)
})
