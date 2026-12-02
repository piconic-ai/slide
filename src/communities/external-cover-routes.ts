import { saveExternalCover } from './external-cover-store'
import { Hono } from 'hono'
import { discoverExternalCover } from './external-oembed-client'
import { publicEmbedUrl } from './external-oembed'
import { readPublicExternalTalk } from './public-external-talk-store'

export const externalCoverRoutes = new Hono<{ Bindings: Env }>()

externalCoverRoutes.get('/covers/external-talk/:id{[1-9][0-9]*}', async (c) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id)) return c.notFound()
  const talk = await readPublicExternalTalk(c.env.DB, id)
  if (!talk) return c.notFound()
  const { PUBLIC_ORIGIN, CONTENT_ORIGIN } = c.env
  const source = publicEmbedUrl(talk.url, PUBLIC_ORIGIN, CONTENT_ORIGIN)
  if (!source) return c.notFound()

  const now = Date.now()
  const fresh =
    talk.coverSource === talk.url &&
    talk.coverExpires !== null &&
    talk.coverExpires > now
  const image = fresh
    ? talk.coverImage
    : await discoverExternalCover(source.href, PUBLIC_ORIGIN, CONTENT_ORIGIN)
  if (!fresh && !(await saveExternalCover(c.env.DB, id, talk.url, image, now)))
    return c.notFound()
  const destination =
    image && publicEmbedUrl(image, PUBLIC_ORIGIN, CONTENT_ORIGIN)
  return destination ? c.redirect(destination.href, 302) : c.notFound()
})
