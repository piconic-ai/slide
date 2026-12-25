import { z } from 'zod'
import {
  defineHandler,
  notFound,
} from '../../../../../covers/cover-shared-routes'
import { parseSmallCover } from '../../../../../covers/small-cover'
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
  if (!asked || !isLang(param.language)) return notFound(c)
  return answerTranslatedCover(
    c,
    { deploymentId: asked.deploymentId, language: param.language },
    (source) => {
      const small = smallCover(c, source, asked.width)
      return {
        ...small,
        answer: async () => {
          const image = await small.ask()
          if (image.ok) return smallCoverAnswer(c, small, image)
          await image.body?.cancel()
          return null
        },
      }
    },
  )
})
