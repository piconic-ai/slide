import { handleSchema } from '../../../../../share/handle'
import { z } from 'zod'
import { readSharedDeployment } from '../../../../../share/store'
import { localDeckPath } from '../../../../../communities/linked-deck-url'
import {
  defineHandler,
  ExternalEnv,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler({
  response: z.strictObject({ title: z.string(), author: handleSchema }),
})(async (c) => {
  const local = localDeckPath(c.req.query('url') ?? '', c.env.PUBLIC_ORIGIN)
  if (local?.kind !== 'deck' && local?.kind !== 'page') return c.notFound()
  const deck = await readSharedDeployment(c.env.DB, local.handle, local.slug)
  if (!deck) return c.notFound()
  c.header('Cache-Control', 'no-store')
  return { title: deck.title ?? local.slug, author: local.handle }
})
