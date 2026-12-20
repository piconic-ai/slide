import { z } from 'zod'
import { contentBaseOf } from '../../../preview/config'
import { coverUrl } from '../../../share/cover'
import { isPublicDeployment } from '../../../share/store'
import { NO_STORE_HEADERS, parsePageFile } from '../../../covers/shot'
import { readPageSource } from '../../../covers/store'
import {
  defineHandler,
  CoverEnv,
  notFound,
  CoverContext,
  answerShot,
  readerHeaders,
  COVER_CACHE,
  takeShot,
  safeExports,
  retryLater,
} from '../../../covers/cover-shared-routes'

/**
 * The deck's cover, for a page the browser could not take. It is not the
 * page's image, so it carries no validator and nothing may keep it: the
 * next request tries the page again.
 */
async function coverInstead(
  c: CoverContext,
  deploymentId: string,
  coverPath: string | null,
) {
  if (coverPath !== null) {
    // The deck's own image is one of its files, served from its origin.
    const base = contentBaseOf(c.env)
    if (!base) return notFound(c)
    c.header('Cache-Control', 'no-store')
    return c.redirect(coverUrl(base, deploymentId, coverPath), 302)
  }
  const shot = await takeShot(c, { kind: 'cover', deploymentId })
  if (!shot.ok) {
    await shot.body?.cancel()
    return shot.status === 404
      ? notFound(c)
      : retryLater(c, shot.headers.get('Retry-After') ?? undefined)
  }
  return c.body(shot.body ?? '', 200, {
    ...NO_STORE_HEADERS,
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
  })
}

/**
 * The image of one page of a deployment anyone may see now. D1 is read on
 * every request, as for the cover.
 */
export default defineHandler({
  param: z.object({ deployment: z.string(), file: z.string() }),
})(async (c, { param }) => {
  const target = parsePageFile(param.deployment, param.file)
  if (!target) return notFound(c)
  const [isPublic, source] = await Promise.all([
    isPublicDeployment(c.env.DB, target.deploymentId),
    readPageSource(c.env.DB, target.deploymentId),
  ])
  if (!isPublic || !source) return notFound(c)
  c.set('embeddableImage', true)
  return answerShot(c, target, () =>
    coverInstead(c, target.deploymentId, source.coverPath),
  )
})
