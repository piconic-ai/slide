import { privateAccessPage } from '../site/private-page-routes'
import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../auth/owner-middleware'
import { revokeConnection } from './connections-store'

/** The settings' action on the agents an author connected. */
export const connectionRoutes = new Hono<{ Bindings: Env }>()

connectionRoutes.post('/settings/agents/:id/revoke', csrf(), async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return privateAccessPage(c, 'sign-in')
  await revokeConnection(
    c.env.DB,
    owner.userId,
    c.req.param('id'),
    Math.floor(Date.now() / 1000),
  )
  return c.redirect('/settings#agents', 303)
})
