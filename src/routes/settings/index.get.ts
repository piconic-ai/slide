import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import {
  signedOutPage,
  settingsPage,
  Outcome,
  savedFields,
} from '../../site/settings-shared-routes'

export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return signedOutPage(c)
  const done = c.req.query('saved')
  return settingsPage(
    c,
    owner,
    {
      saved: done === 'profile',
      picture:
        done === 'picture'
          ? { kind: 'changed' }
          : done === 'picture-removed'
            ? { kind: 'removed' }
            : undefined,
      devices: done === 'signed-out-device' ? done : 'none',
    },
    200,
  )
})
