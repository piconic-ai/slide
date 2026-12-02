import { Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { isUserId } from '../profile/face'
import { handleSchema } from '../share/handle'
import { profilePath } from '../share/path'
import type { ModeratorNotice } from './moderator-page'
import { adminRequest, communityIdOf } from './edit-routes'
import {
  appointModerator,
  removeModerator,
  searchModeratorAccounts,
} from './moderator-store'

type ModeratorEnv = {
  Bindings: Env
  Variables: { admin: NonNullable<Awaited<ReturnType<typeof adminRequest>>> }
}

export const moderatorRoutes = new Hono<ModeratorEnv>()
const path = '/communities/:id/moderators'
moderatorRoutes.use(`${path}/*`, async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const admin = await adminRequest(c, communityIdOf(c.req.param('id')))
  if (!admin) return c.notFound()
  c.set('admin', admin)
  return next()
})

moderatorRoutes.get(`${path}/accounts`, async (c) => {
  const query = handleSchema.safeParse(
    c.req.query('q')?.trim().replace(/^@/u, '').toLowerCase(),
  )
  return c.json(
    query.success ? await searchModeratorAccounts(c.env.DB, query.data) : [],
  )
})

const editPath = (
  admin: ModeratorEnv['Variables']['admin'],
  notice: ModeratorNotice,
) =>
  `${profilePath(admin.community.handle)}/edit?notice=${notice}#community-moderators`

moderatorRoutes.post(path, csrf(), async (c) => {
  const admin = c.get('admin')
  const { userId, handle } = await c.req.parseBody({ all: true })
  const selected = handleSchema.safeParse(handle)
  if (!selected.success || typeof userId !== 'string' || !isUserId(userId))
    return c.redirect(editPath(admin, 'moderator-unknown'), 303)
  const notice = await appointModerator(c.env.DB, {
    adminId: admin.owner.userId,
    communityId: admin.community.id,
    userId,
    handle: selected.data,
    now: Math.floor(Date.now() / 1000),
  })
  return c.redirect(editPath(admin, notice), 303)
})

moderatorRoutes.post(`${path}/:user/remove`, csrf(), async (c) => {
  const admin = c.get('admin')
  const notice = await removeModerator(c.env.DB, {
    adminId: admin.owner.userId,
    communityId: admin.community.id,
    userId: c.req.param('user'),
  })
  return c.redirect(editPath(admin, notice), 303)
})
