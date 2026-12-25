import { z } from 'zod'
import { contentBaseOf } from '../../../../preview/config'
import { storedFileUrl } from '../../../../preview/stored-file'
import { coverUrl } from '../../../../share/cover'
import { defineHandler, notFound } from '../../../../covers/cover-shared-routes'
import { shotUrl } from '../../../../covers/shot'
import { parseSmallCover, smallCoverName } from '../../../../covers/small-cover'
import {
  answerSmallCover,
  smallCover,
} from '../../../../covers/small-cover-routes'
import { readPublicCover } from '../../../../covers/store'

/**
 * The cover of a deployment anyone may see now, made small for a list
 * (F44-AC52): its first slide as the service takes it, or the image its deck
 * names. D1 is read on every request, as for the cover itself (F44-AC55).
 */
export default defineHandler({
  param: z.object({ width: z.string(), file: z.string() }),
})(async (c, { param }) => {
  const asked = parseSmallCover(param.width, param.file)
  const base = contentBaseOf(c.env)
  const cover =
    asked && base && (await readPublicCover(c.env.DB, asked.deploymentId))
  if (!cover) return notFound(c)
  const { deploymentId, width } = asked
  const itself = coverUrl(base, deploymentId, cover.path)
  if (cover.path !== null && !cover.file) {
    c.header('Cache-Control', 'no-store')
    return c.redirect(itself, 302)
  }
  const source = cover.file
    ? storedFileUrl({ deploymentId, ...cover.file })
    : shotUrl({ kind: 'cover', deploymentId })
  const name = await smallCoverName(source, width)
  return answerSmallCover(c, smallCover(c, name), itself)
})
