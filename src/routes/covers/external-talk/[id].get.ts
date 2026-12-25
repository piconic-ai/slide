import { z } from 'zod'
import { defineHandler } from '@/zero/server'
import { externalTalkCover } from '../../../communities/external-cover-routes'

export const constraints = { id: '[1-9][0-9]*' }

export default defineHandler({ param: z.object({ id: z.string() }) })(async (
  c,
  { param },
) => {
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  const image = await externalTalkCover(c.env, param.id)
  return image ? c.redirect(image.href, 302) : c.notFound()
})
