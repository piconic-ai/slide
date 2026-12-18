import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { defineHandler } from '../app/handler-routes'
import { currentOwner } from './owner-middleware'
import { endOwnerSession, ownerSession } from './owner-session'
import { endSession } from './sessions-store'
import { doneOrBack } from '../site/form-response-routes'

const auth = new Hono<{ Bindings: Env }>()
auth.use('*', async (c, next) => {
  await next()
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
})

auth.post(
  '/logout',
  defineHandler(csrf(), async (c) => {
    await endOwnerSession(c)
    return doneOrBack(c, '/')
  }),
)
auth.post(
  '/logout-device',
  defineHandler(csrf(), async (c) => {
    const session = await ownerSession(c)
    if (!session) return c.json({ error: 'Not signed in' }, 401)
    const form = await c.req.parseBody()
    const target = typeof form.session === 'string' ? form.session : ''
    // Only the person's own rows match; anything else ends nothing (F28-AC110).
    if (target) await endSession(c.env.DB, session.owner, target)
    return c.redirect('/settings?saved=signed-out-device#account', 303)
  }),
)
auth.get(
  '/owner',
  defineHandler({
    response: z.strictObject({ userId: z.string(), login: z.string() }),
  })(async (c) => {
    const owner = await currentOwner(c)
    if (!owner)
      throw new HTTPException(401, {
        res: c.json({ error: 'Not signed in' }, 401),
      })
    return owner
  }),
)
export { auth as authRoutes }
