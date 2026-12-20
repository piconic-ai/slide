import { Hono } from 'hono'
import { mountFileRoutes } from '../app/file-routes'
import { contentLangDetector } from '../site/lang'
import type { CachedFiles, ContentEnv } from './content-shared-routes'
import { privateHeaders } from './pages'

/**
 * Routes served on a deployment's own content origin. Public files are read
 * through `cachedFiles` after authorization; without it, as in tests that
 * pass no ExecutionContext, they are read from R2 directly.
 */
export function contentApp(
  deploymentId: string,
  cachedFiles: CachedFiles | null,
) {
  const app = new Hono<ContentEnv>()
  app.use(contentLangDetector)
  app.use('*', async (c, next) => {
    await next()
    // Owner-only unless a handler chose a public policy.
    for (const [name, value] of Object.entries(privateHeaders))
      if (!c.res.headers.has(name)) c.header(name, value)
  })
  app.use(async (c, next) => {
    c.set('deploymentId', deploymentId)
    c.set('cachedFiles', cachedFiles)
    await next()
  })
  const target = app as unknown as Parameters<typeof mountFileRoutes>[0]
  mountFileRoutes(target, 'main', undefined, 'content')
  return app
}
