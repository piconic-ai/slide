import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { currentOwner } from '../../auth/owner-middleware'
import { countUnread } from '../../notifications/store'
import { readProfile } from '../../profile/store'
import { readHandle } from '../../share/store'
import { sessionView } from '../../site/session-view'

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
export default defineHandler({ response: sessionViewSchema })(async (c) => {
  // Every page asks this, and Chrome keeps no signed-in page to go back to that
  // got an answer with no-store (F53-AC11). The header keeps as much of it in the
  // browser itself (SESSION_HINT_KEY).
  c.header('Cache-Control', 'private, no-cache')
  c.header('Vary', 'Cookie', { append: true })
  const owner = await currentOwner(c)
  if (!owner) return sessionView(null, null, null)
  const [handle, profile, unread] = await Promise.all([
    readHandle(c.env.DB, owner.userId),
    readProfile(c.env.DB, owner.userId),
    // The dot only adds to the header; it is drawn without it.
    countUnread(c.env.DB, owner.userId).catch(() => 0),
  ])
  return sessionView(owner, handle, profile?.avatarUrl ?? null, unread)
})
