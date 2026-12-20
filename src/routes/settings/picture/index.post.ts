import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../../../auth/owner-middleware'
import {
  PICTURE_PNG_MAX_BYTES,
  PICTURE_SMALL_PNG_MAX_BYTES,
  type PictureRefusal,
} from '../../../profile/picture-policy'
import {
  cleanPicturePng,
  cleanSmallPicturePng,
} from '../../../profile/picture-png'
import { savePicture } from '../../../profile/picture-store'
import {
  signedOutPage,
  settingsPage,
  Outcome,
  savedFields,
} from '../../../site/settings-shared-routes'

/** Room for the form around a picture's bytes. */
const FORM_OVERHEAD_BYTES = 64 * 1024

/**
 * The small copy sent beside the picture: null when none was sent, the
 * cleaned bytes when it is a 96 by 96 PNG, or 'refused' for anything else.
 */
async function smallCopyOf(
  sent: unknown,
): Promise<Uint8Array | null | 'refused'> {
  if (!(sent instanceof File) || sent.size === 0) return null
  if (sent.size > PICTURE_SMALL_PNG_MAX_BYTES) return 'refused'
  const small = cleanSmallPicturePng(new Uint8Array(await sent.arrayBuffer()))
  return small.kind === 'ok' ? small.bytes : 'refused'
}

/**
 * The settings page shrinks a chosen picture in the browser and sends a
 * 256 by 256 PNG, with a 96 by 96 copy for the places that show it small.
 * The service keeps those PNGs, stripped of the chunks they are not shown
 * with, and refuses anything else, however it was sent.
 */
export default defineHandler(csrf(), async (c) => {
  const owner = await currentOwner(c)
  if (!owner) return signedOutPage(c)
  const refuse = (reason: PictureRefusal) =>
    settingsPage(c, owner, { picture: { kind: 'refused', reason } }, 400)
  // A body far over the limit is refused before it is read.
  const declared = Number(c.req.header('Content-Length') ?? 0)
  if (
    declared >
    PICTURE_PNG_MAX_BYTES + PICTURE_SMALL_PNG_MAX_BYTES + FORM_OVERHEAD_BYTES
  )
    return refuse('not_shrunk')
  const body = await c.req.parseBody()
  const file = body.picture
  if (!(file instanceof File) || file.size === 0) return refuse('no_file')
  if (file.size > PICTURE_PNG_MAX_BYTES) return refuse('not_shrunk')
  const picture = cleanPicturePng(new Uint8Array(await file.arrayBuffer()))
  if (picture.kind === 'refused') return refuse('not_shrunk')
  const small = await smallCopyOf(body.picture_small)
  if (small === 'refused') return refuse('not_shrunk')
  await savePicture(
    { database: c.env.DB, bucket: c.env.UPLOADS },
    {
      userId: owner.userId,
      bytes: picture.bytes,
      small,
      contentType: 'image/png',
      // In milliseconds: the time is the picture's version in its address.
      now: Date.now(),
    },
  )
  return c.redirect(
    routeOf('GET /settings', { query: { saved: 'picture' } }) + '#profile',
    303,
  )
})
