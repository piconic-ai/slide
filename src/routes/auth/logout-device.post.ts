import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { ownerSession } from '../../auth/owner-session'
import { endSession } from '../../auth/sessions-store'

export default defineHandler(csrf(), async (c) => {
  const session = await ownerSession(c)
  if (!session) return c.json({ error: 'Not signed in' }, 401)
  const form = await c.req.parseBody()
  const target = typeof form.session === 'string' ? form.session : ''
  // Only the person's own rows match; anything else ends nothing (F28-AC110).
  if (target) await endSession(c.env.DB, session.owner, target)
  return c.redirect(
    routeOf('GET /settings', { query: { saved: 'signed-out-device' } }) +
      '#account',
    303,
  )
})
