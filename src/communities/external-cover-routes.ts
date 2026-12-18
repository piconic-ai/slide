import { z } from 'zod'
import { defineHandler } from '../app/handler-routes'
import { serviceOrigins } from '../site/service-origins'
import { saveExternalCover } from './external-cover-store'
import { Hono } from 'hono'
import { discoverExternalCover } from './external-oembed-client'
import { publicEmbedUrl } from './external-oembed'
import { readPublicExternalTalk } from './public-external-talk-store'

export const externalCoverRoutes = new Hono<{ Bindings: Env }>()

externalCoverRoutes.get(
  '/covers/external-talk/:id{[1-9][0-9]*}',
  defineHandler({ param: z.object({ id: z.string() }) })(
    async (c, { param }) => {
      c.header('Cache-Control', 'no-store')
      c.header('Referrer-Policy', 'no-referrer')
      const id = Number(param.id)
      if (!Number.isSafeInteger(id)) return c.notFound()
      const talk = await readPublicExternalTalk(c.env.DB, id)
      if (!talk) return c.notFound()
      const own = serviceOrigins(c.env)
      const source = publicEmbedUrl(talk.url, own)
      if (!source) return c.notFound()

      const now = Date.now()
      const fresh =
        talk.coverSource === talk.url &&
        talk.coverExpires !== null &&
        talk.coverExpires > now
      const image = fresh
        ? talk.coverImage
        : await discoverExternalCover(source.href, own)
      if (
        !fresh &&
        !(await saveExternalCover(c.env.DB, id, talk.url, image, now))
      )
        return c.notFound()
      const destination = image && publicEmbedUrl(image, own)
      return destination ? c.redirect(destination.href, 302) : c.notFound()
    },
  ),
)
