import { readPublicExternalTalk } from '../../../../../communities/public-external-talk-store'
import { communityIdOf } from '../../../../../communities/edit-shared-routes'

export default (async (c, next) => {
  const talkId = communityIdOf(c.req.param('talk'))
  if (talkId === null) return c.notFound()
  const { community, owner } = c.get('editor')
  const target = { communityId: community.id, userId: owner.userId, talkId }
  const talk = await readPublicExternalTalk(c.env.DB, talkId, true)
  if (!talk || talk.communityId !== community.id) return c.notFound()
  if (talk.linkedDeckId && c.req.path.endsWith('/edit')) return c.notFound()
  c.set('target', target)
  c.set('talk', talk)
  return next()
}) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>
