import { z } from 'zod'
import { externalTalkCover } from '../../../../../communities/external-cover-routes'
import {
  defineHandler,
  notFound,
} from '../../../../../covers/cover-shared-routes'
import {
  outsideCoverName,
  parseSmallWidth,
} from '../../../../../covers/small-cover'
import {
  answerSmallCover,
  smallCover,
} from '../../../../../covers/small-cover-routes'

export const constraints = { id: '[1-9][0-9]*' }

/**
 * The cover of a listed slide on another site, made small (F44-AC52). Where
 * that cannot be, the reader is led to the image itself, as by the cover that
 * is not made small. Whether the slide may still be seen is read every time.
 */
export default defineHandler({
  param: z.object({ width: z.string(), id: z.string() }),
})(async (c, { param }) => {
  const width = parseSmallWidth(param.width)
  const image = width && (await externalTalkCover(c.env, param.id))
  if (!image) return notFound(c)
  c.header('Referrer-Policy', 'no-referrer')
  const name = await outsideCoverName(image.href, width, Date.now())
  return answerSmallCover(c, smallCover(c, name), image.href)
})
