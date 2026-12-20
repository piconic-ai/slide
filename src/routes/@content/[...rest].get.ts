import { routeOf } from '@/zero/shared'
import { getCookie } from 'hono/cookie'
import { decideAccess, requestedFile } from '../../preview/access'
import { readAccessFacts } from '../../preview/access-store'
import {
  defineHandler,
  fileHeaders,
  frameAncestorOf,
  frameFailureOf,
  frameUnavailable,
  isTopPage,
  now,
  pageInjection,
  serveOwnerFile,
  servePublicFile,
  tokenSchema,
  workerSrcOf,
} from '../../preview/content-shared-routes'
import { ownerSessionApplies } from '../../preview/fetch-site'
import { PREVIEW_COOKIE, reopenPage } from '../../preview/pages'
import { langOf } from '../../site/lang'

export default defineHandler(async (c) => {
  const deploymentId = c.get('deploymentId')
  const cachedFiles = c.get('cachedFiles')
  const at = now()
  const path = requestedFile(c.req.path)
  const sessionToken = tokenSchema.safeParse(getCookie(c, PREVIEW_COOKIE))
  // Another deployment's page gets no more than an anonymous reader.
  const ownSession =
    sessionToken.success && ownerSessionApplies(c.req.header('Sec-Fetch-Site'))
  const facts = await readAccessFacts(c.env.DB, {
    deploymentId,
    sessionToken: ownSession ? sessionToken.data : null,
    now: at,
    path,
  })
  // Authorization comes before any stored byte is read; the file's row
  // came in the same trip and is used only once access is granted.
  const access = decideAccess(facts, at)
  const failure =
    (access.kind === 'reopen' || access.kind === 'not_found') &&
    frameFailureOf(c, access.kind)
  if (failure)
    return frameUnavailable(c, failure, access.kind === 'reopen' ? 401 : 404)
  if (access.kind === 'reopen')
    return c.html(
      reopenPage(
        new URL(routeOf('GET /my/slides'), c.env.PUBLIC_ORIGIN).href,
        langOf(c),
      ),
      401,
    )
  if (access.kind === 'not_found') return c.text('Not found', 404)
  const { file } = facts
  if (!path || !file) return c.text('Not found', 404)
  const headers = fileHeaders(
    file.mediaType,
    frameAncestorOf(access.kind, c.env.PUBLIC_ORIGIN),
    workerSrcOf(access.kind, new URL(c.req.url).origin),
  )
  const injection = isTopPage(path, file.mediaType)
    ? await pageInjection(c)
    : null
  return access.kind === 'owner'
    ? serveOwnerFile(c, file, headers, injection)
    : servePublicFile(
        c,
        { deploymentId, ...file },
        headers,
        cachedFiles,
        injection,
      )
})
