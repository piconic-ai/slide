import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../../auth/owner-middleware'
import { checkProfile, fieldsOfForm } from '../../profile/profile-input'
import { readProfile, saveProfile } from '../../profile/store'
import { forgetGravatar } from '../../profile/gravatar-store'
import {
  signedOutPage,
  settingsPage,
  Outcome,
  savedFields,
} from '../../site/settings-shared-routes'

export default defineHandler(csrf(), async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return signedOutPage(c)
  const body = await c.req.parseBody({ all: true })
  const current = await readProfile(c.env.DB, owner.userId)
  const fields = fieldsOfForm(body, current?.useGravatar ?? true)
  const check = checkProfile(fields)
  if (check.kind === 'invalid')
    return settingsPage(c, owner, { fields, problems: check.problems }, 400)
  await saveProfile(c.env.DB, owner.userId, check.profile)
  // Turned off, the kept Gravatar picture has no use: it goes (saveProfile
  // forgets when it was asked).
  if (current?.useGravatar !== false && !check.profile.useGravatar)
    await forgetGravatar(c.env.UPLOADS, owner.userId)
  return c.redirect(
    routeOf('GET /settings', { query: { saved: 'profile' } }) + '#profile',
    303,
  )
})
