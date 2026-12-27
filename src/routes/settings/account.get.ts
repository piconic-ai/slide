import { defineHandler } from '@/zero/server'
import { ownerSession } from '../../auth/owner-session'
import { listDeviceSessions } from '../../auth/sessions-store'
import { readEmail } from '../../profile/store'
import { readHandle } from '../../share/store'
import { accountSettings } from '../../site/settings-pages'
import { settingsPage } from '../../site/settings-shared-routes'

export default defineHandler((c) =>
  settingsPage(c, 'account', async (owner, lang) => {
    const session = await ownerSession(c)
    const [handle, email, devices] = await Promise.all([
      readHandle(c.env.DB, owner.userId),
      readEmail(c.env.DB, owner.userId),
      session
        ? listDeviceSessions(
            c.env.DB,
            { userId: owner.userId, sessionId: session.id },
            new Date(),
          )
        : [],
    ])
    const done = c.req.query('saved')
    return accountSettings(
      {
        login: owner.login,
        // Whoever has an owner session has an account, so both exist.
        handle: handle ?? owner.login,
        email: email ?? '',
        devices,
        notice: done === 'signed-out-device' ? done : 'none',
      },
      lang,
    )
  }),
)
