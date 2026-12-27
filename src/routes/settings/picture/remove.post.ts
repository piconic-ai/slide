import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../../../auth/owner-middleware'
import { removePicture } from '../../../profile/picture-store'
import { signedOutPage } from '../../../site/settings-shared-routes'

export default defineHandler(csrf(), async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return signedOutPage(c, 'profile')
  await removePicture(
    { database: c.env.DB, bucket: c.env.UPLOADS },
    owner.userId,
  )
  return c.redirect(
    routeOf('GET /settings/profile', { query: { saved: 'picture-removed' } }),
    303,
  )
})
