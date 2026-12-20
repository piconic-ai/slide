import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { serviceOrigins } from '../../../site/service-origins'
import { saveExternalCover } from '../../../communities/external-cover-store'
import { discoverExternalCover } from '../../../communities/external-oembed-client'
import { publicEmbedUrl } from '../../../communities/external-oembed'
import { readPublicExternalTalk } from '../../../communities/public-external-talk-store'

export const constraints = { id: '[1-9][0-9]*' }

export default defineHandler({ param: z.object({ id: z.string() }) })(async (
  c,
  { param },
) => {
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
  if (!fresh && !(await saveExternalCover(c.env.DB, id, talk.url, image, now)))
    return c.notFound()
  const destination = image && publicEmbedUrl(image, own)
  return destination ? c.redirect(destination.href, 302) : c.notFound()
})
