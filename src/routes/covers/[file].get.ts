import { z } from 'zod'
import { isPublicDeployment } from '../../share/store'
import { parseCoverFile } from '../../covers/shot'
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
} from '../../covers/cover-shared-routes'

/**
 * The generated cover of a deployment anyone may see now. D1 is read on
 * every request, before the internal cache, so a stopped or replaced deck's
 * cover is no longer given out.
 */
export default defineHandler({ param: z.object({ file: z.string() }) })(async (
  c,
  { param },
) => {
  const target = parseCoverFile(param.file)
  if (!target || !(await isPublicDeployment(c.env.DB, target.deploymentId)))
    return notFound(c)
  c.set('embeddableImage', true)
  return answerShot(c, target, (after) => retryLater(c, after))
})
