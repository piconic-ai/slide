import { routeOf } from '@/zero/shared'
import { z } from 'zod'
import {
  defineHandler,
  notFound,
} from '../../../../../covers/cover-shared-routes'
import {
  parseSmallCover,
  smallCoverName,
} from '../../../../../covers/small-cover'
import {
  smallCover,
  smallCoverAnswer,
} from '../../../../../covers/small-cover-routes'
import { answerTranslatedCover } from '../../../../../covers/translated-image-shot-routes'
import { isLang } from '../../../../../site/i18n'

/**
 * The translated cover of a deployment anyone may see now, made small. Where
 * there is none, or none yet, it answers as the translated cover itself does,
 * which the page that asks for it understands.
 */
export default defineHandler({
  param: z.object({
    width: z.string(),
    language: z.string(),
    file: z.string(),
  }),
})(async (c, { param }) => {
  const asked = parseSmallCover(param.width, param.file)
  // An escaped spelling is another path, as for the cover itself (F50-AC247).
  const path = routeOf('GET /covers/small/:width/:language/:file', {
    params: param,
  })
  if (!asked || !isLang(param.language) || new URL(c.req.url).pathname !== path)
    return notFound(c)
  return answerTranslatedCover(
    c,
    {
      target: { kind: 'cover', deploymentId: asked.deploymentId },
      language: param.language,
    },
    async (source) => {
      const small = smallCover(c, await smallCoverName(source, asked.width))
      return {
        ...small,
        answer: (image) => smallCoverAnswer(c, small, image),
      }
    },
  )
})
