import { Hono } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { z } from 'zod'
import { currentOwner } from '../auth/owner-middleware'
import { countUnread } from '../notifications/store'
import { readProfile } from '../profile/store'
import { readHandle } from '../share/store'
import { sessionView } from './session-view'

export const startRoutes = new Hono<{ Bindings: Env }>()

/**
 * The page that explained signing in is gone: the top page is where slides
 * are put, and the header's way in goes to the login page. Old links land
 * on the top page.
 */
startRoutes.get(
  '/start',
  defineHandler((c) => c.redirect('/', 303)),
)

const sessionViewSchema = z.discriminatedUnion('signedIn', [
  z.strictObject({ signedIn: z.literal(false) }),
  z.strictObject({
    signedIn: z.literal(true),
    login: z.string(),
    handle: z.string().nullable(),
    avatarUrl: z.string().nullable(),
    unread: z.number(),
  }),
])

/** Who is signed in, for the header's menu. It names only the visitor. */
startRoutes.get(
  '/api/session',
  defineHandler({ response: sessionViewSchema })(async (c) => {
    c.header('Cache-Control', 'no-store')
    const owner = await currentOwner(c)
    if (!owner) return sessionView(null, null, null)
    const [handle, profile, unread] = await Promise.all([
      readHandle(c.env.DB, owner.userId),
      readProfile(c.env.DB, owner.userId),
      // The dot only adds to the header; it is drawn without it.
      countUnread(c.env.DB, owner.userId).catch(() => 0),
    ])
    return sessionView(owner, handle, profile?.avatarUrl ?? null, unread)
  }),
)
