import { defineHandler } from '@/zero/server'
import { FACE_ASKED_AGAIN, FACE_KEPT } from '../../../../profile/face'
import type { CommunityImage } from '../../../../communities/image-policy'
import { readCommunityImage } from '../../../../communities/image-store'
import { findCommunity } from '../../../../communities/page-store'
import {
  imagePathSchema,
  communityPathSchema,
  communityIdOf,
} from '../../../../communities/edit-shared-routes'

/** What every picture answer says: an image and nothing else. */
const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
} as const

export const constraints = { image: '(?:logo|cover)' }

/**
 * A community's logo or cover, as it was put up. Asked for under its own
 * version, it may be kept long; otherwise it is asked for again.
 */
export default defineHandler({ param: imagePathSchema })(async (
  c,
  { param },
) => {
  const communityId = communityIdOf(param.id)
  const image = param.image as CommunityImage
  const community =
    communityId === null ? null : await findCommunity(c.env.DB, communityId)
  const at = community
    ? image === 'logo'
      ? community.logoAt
      : community.coverAt
    : null
  const stored =
    community && at !== null
      ? await readCommunityImage(c.env.UPLOADS, community.id, image)
      : null
  if (!stored)
    return new Response(null, {
      status: 404,
      headers: { ...IMAGE_HEADERS, 'Cache-Control': FACE_ASKED_AGAIN },
    })
  return new Response(stored.body, {
    headers: {
      ...IMAGE_HEADERS,
      'Content-Type': 'image/png',
      'Cache-Control':
        c.req.query('v') === String(at) ? FACE_KEPT : FACE_ASKED_AGAIN,
    },
  })
})
