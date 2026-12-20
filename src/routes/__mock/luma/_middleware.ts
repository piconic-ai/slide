import { feedModeOf } from '../../../feeds/feed-mode'

export default (async (c, next) => {
  const mode = feedModeOf({
    mock: c.env.LUMA_FEED_MOCK,
    publicOrigin: c.env.PUBLIC_ORIGIN,
  })
  if (mode !== 'mock') return c.notFound()
  await next()
}) satisfies import('hono').MiddlewareHandler<{ Bindings: Env }>
