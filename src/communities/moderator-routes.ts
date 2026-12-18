import { createFactory } from 'hono/factory'
import { z } from 'zod'
import { Hono, type Context } from 'hono'
import { csrf } from 'hono/csrf'
import { isUserId } from '../profile/face'
import { handleSchema } from '../share/handle'
import { profilePath } from '../share/path'
import type { ModeratorNotice } from './moderator-text'
import { adminRequest, communityIdOf } from './edit-routes'
import {
  appointModerator,
  listCommunityModerators,
  removeModerator,
  searchModeratorAccounts,
} from './moderator-store'

type ModeratorEnv = {
  Bindings: Env
  Variables: { admin: NonNullable<Awaited<ReturnType<typeof adminRequest>>> }
}

// The middleware sets admin for the handlers.
const { defineHandler } = createFactory<ModeratorEnv>()

export const moderatorRoutes = new Hono<ModeratorEnv>()
const path = '/communities/:id/moderators'
moderatorRoutes.use(`${path}/*`, async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  const admin = await adminRequest(c, communityIdOf(c.req.param('id')))
  if (!admin) return c.notFound()
  c.set('admin', admin)
  return next()
})

const moderatorSchema = z.strictObject({
  userId: z.string(),
  handle: handleSchema,
  name: z.string().nullable(),
})

moderatorRoutes.get(
  `${path}/accounts`,
  defineHandler({
    response: z.array(
      moderatorSchema.extend({ avatarUrl: z.string().nullable() }),
    ),
  })(async (c) => {
    const query = handleSchema.safeParse(
      c.req.query('q')?.trim().replace(/^@/u, '').toLowerCase(),
    )
    return query.success
      ? await searchModeratorAccounts(c.env.DB, query.data)
      : []
  }),
)

moderatorRoutes.get(
  path,
  defineHandler({ response: z.array(moderatorSchema).readonly() })((c) =>
    listCommunityModerators(c.env.DB, c.get('admin').community.id),
  ),
)

function mutationResult(c: Context<ModeratorEnv>, notice: ModeratorNotice) {
  if (c.req.header('Accept') === 'application/json') {
    const changed =
      notice === 'moderator-added' || notice === 'moderator-removed'
    return c.json({ notice }, changed ? 200 : 409)
  }
  return c.redirect(
    profilePath(c.get('admin').community.handle) +
      '/edit?notice=' +
      notice +
      '#community-moderators',
    303,
  )
}

moderatorRoutes.post(
  path,
  defineHandler(csrf(), async (c) => {
    const admin = c.get('admin')
    const { userId, handle } = await c.req.parseBody({ all: true })
    const selected = handleSchema.safeParse(handle)
    if (!selected.success || typeof userId !== 'string' || !isUserId(userId))
      return mutationResult(c, 'moderator-unknown')
    const notice = await appointModerator(c.env.DB, {
      adminId: admin.owner.userId,
      communityId: admin.community.id,
      userId,
      handle: selected.data,
      now: Math.floor(Date.now() / 1000),
    })
    return mutationResult(c, notice)
  }),
)

moderatorRoutes.post(
  `${path}/:user/remove`,
  defineHandler({ param: z.object({ user: z.string() }) })(
    csrf(),
    async (c, { param }) => {
      const admin = c.get('admin')
      const notice = await removeModerator(c.env.DB, {
        adminId: admin.owner.userId,
        communityId: admin.community.id,
        userId: param.user,
      })
      return mutationResult(c, notice)
    },
  ),
)
