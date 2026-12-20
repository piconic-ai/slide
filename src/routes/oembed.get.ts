import { z } from 'zod'
import { HTTPException } from 'hono/http-exception'
import { contentBaseOf } from '../preview/config'
import { readProfile } from '../profile/store'
import { profilePath, sharePath } from '../share/path'
import { readSharedDeployment } from '../share/store'
import { recordFrom } from '../metrics/record-routes'
import { embedCodeOf } from '../embed/code'
import {
  OEMBED_LIMIT_ERROR,
  oembedResponse,
  oembedSize,
  parseOEmbedUrl,
} from '../embed/oembed'
import { defineHandler, EmbedEnv } from '../embed/shared-routes'

/**
 * oEmbed: tells a site how to embed a share URL it was given. Only public
 * slides are answered, with the code their author would copy; a URL that is
 * no share URL of this service, and slides a share URL would not show, are
 * not found. Given `maxwidth` or `maxheight`, the size reported and the
 * size the code names both fit them; a limit that is no positive number,
 * or a height with no room for slides above the line, is a bad request. Only JSON is spoken.
 */
export default defineHandler({
  response: z.strictObject({
    type: z.string(),
    version: z.string(),
    title: z.string(),
    author_name: z.string(),
    author_url: z.string(),
    provider_name: z.string(),
    provider_url: z.string(),
    html: z.string(),
    width: z.number(),
    height: z.number(),
  }),
})(async (c) => {
  c.header('Cache-Control', 'no-cache')
  const format = c.req.query('format')
  if (format !== undefined && format !== 'json')
    throw new HTTPException(501, {
      res: c.json({ error: 'Only format=json is supported' }, 501),
    })
  const size = oembedSize(c.req.query('maxwidth'), c.req.query('maxheight'))
  if (!size)
    throw new HTTPException(400, {
      res: c.json({ error: OEMBED_LIMIT_ERROR }, 400),
    })
  const notFound = () => c.json({ error: 'Not found' }, 404)
  const origin = c.env.PUBLIC_ORIGIN
  const target = parseOEmbedUrl(c.req.query('url'), origin)
  if (!target || !contentBaseOf(c.env))
    throw new HTTPException(404, { res: notFound() })
  const shared = await readSharedDeployment(
    c.env.DB,
    target.handle,
    target.slug,
  )
  if (!shared) throw new HTTPException(404, { res: notFound() })
  recordFrom(c, { name: 'oembed_served' })
  const author = await readProfile(c.env.DB, shared.ownerUserId)
  const title = shared.title ?? target.slug
  const shareUrl = new URL(sharePath(target.handle, target.slug), origin).href
  return oembedResponse({
    html: embedCodeOf(shareUrl, title, size),
    title,
    authorName: author?.name ?? `@${target.handle}`,
    authorUrl: new URL(profilePath(target.handle), origin).href,
    publicOrigin: origin,
    size,
  })
})
