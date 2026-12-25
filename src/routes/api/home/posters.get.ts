import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { currentOwner } from '../../../auth/owner-middleware'
import { listPosters } from '../../../site/home-gatherings-store'
import { parsePosterPage } from '../../../site/home-more-query'
import { HOME_POSTERS_STEP } from '../../../site/home-posters'

const posterSchema = z.strictObject({
  title: z.string(),
  href: z.string(),
  slides: z
    .array(
      z.strictObject({
        title: z.string(),
        href: z.string(),
        cover: z
          .discriminatedUnion('kind', [
            z.strictObject({ kind: z.literal('deployment'), id: z.string() }),
            z.strictObject({
              kind: z.literal('external-talk'),
              id: z.number(),
            }),
          ])
          .nullable(),
      }),
    )
    .readonly(),
})

/**
 * The posters "show more" adds after those on the top page (F44-AC39), without
 * the slides of the people the reader muted or blocked (F44-AC50). Every
 * visitor who is not signed in gets the same, so a shared cache may keep it for
 * a minute.
 */
export default defineHandler({
  response: z.strictObject({
    posters: z.array(posterSchema).readonly(),
    next: z.strictObject({ at: z.number(), key: z.string() }).nullable(),
  }),
})(async (c) => {
  const after = parsePosterPage(c.req.query())
  if (!after)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const viewer =
    (await currentOwner(c, { allowSuspended: true }))?.userId ?? null
  c.header(
    'Cache-Control',
    viewer === null ? 'public, max-age=60' : 'private, no-store',
  )
  c.header('Vary', 'Cookie', { append: true })
  return listPosters(c.env.DB, viewer, { limit: HOME_POSTERS_STEP, after })
})
