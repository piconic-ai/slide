import { routeOf } from '@/zero/shared'
import { recordFrom } from '../metrics/record-routes'
import type { Context } from 'hono'
import { currentOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import { deckTitles, notFoundBody } from '../decks/pages'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { downloadHeaders, isOwnRequest } from './download-headers'

export type ExportContext = Context<{ Bindings: Env }>

export const now = () => Math.floor(Date.now() / 1000)

/**
 * Who asks: the signed-in owner, or the answer to give instead. A request
 * another site caused is refused before anything is read. Someone who is not
 * signed in is sent to sign in. A suspended person is refused by
 * `currentOwner`, which throws what the app answers with the suspension page.
 */
export async function ownerOf(c: ExportContext): Promise<Owner | Response> {
  if (
    !isOwnRequest(
      c.req.header('Sec-Fetch-Site'),
      c.req.header('Sec-Fetch-Dest'),
    )
  )
    return c.text('Forbidden', 403, { 'Cache-Control': 'no-store' })
  const owner = await currentOwner(c)
  if (!owner) {
    c.header('Cache-Control', 'no-store')
    return c.redirect(routeOf('GET /login'), 303)
  }
  return owner
}

/** The page that stands for a slide that is not there, whoever's it is. */
export const slideNotFound = (c: ExportContext) => {
  const lang = langOf(c)
  return privatePage(c, deckTitles(lang).notFoundTitle, notFoundBody(lang), 404)
}

/**
 * One kept copy of the person's own picture, as a download: the picture, or
 * its small copy (F28-AC120), named after them with the given ending.
 */
export async function pictureDownload(
  c: ExportContext,
  read: (bucket: R2Bucket, userId: string) => Promise<R2ObjectBody | null>,
  ending: string,
) {
  const owner = await ownerOf(c)
  if (owner instanceof Response) return owner
  const picture = await read(c.env.UPLOADS, owner.userId)
  if (!picture) return slideNotFound(c)
  recordFrom(c, { name: 'export_downloaded', what: 'picture' })
  return new Response(picture.body, {
    headers: downloadHeaders({
      // The service keeps only PNGs it made itself (F28-AC93).
      contentType: 'image/png',
      fileName: `${owner.login}${ending}.png`,
      length: picture.size,
    }),
  })
}
