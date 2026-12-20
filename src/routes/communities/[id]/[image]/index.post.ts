import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { cleanPng } from '../../../../profile/picture-png'
import { editFormOf } from '../../../../communities/edit-form'
import {
  IMAGE_RULES,
  isCommunityImage,
} from '../../../../communities/image-policy'
import { saveCommunityImage } from '../../../../communities/image-store'
import {
  imagePathSchema,
  communityPathSchema,
  adminRequest,
  AppEnv,
  communityIdOf,
  notFound,
  editPage,
  backToEdit,
} from '../../../../communities/edit-shared-routes'

/** Room for the form around a picture's bytes. */
const FORM_OVERHEAD_BYTES = 64 * 1024

export const constraints = { image: '(?:logo|cover)' }

/**
 * Puts up a logo or a cover (F30-AC29, F30-AC30). The page shrinks the
 * chosen picture in the browser and sends a PNG of the shape the picture
 * takes; the service keeps that PNG, stripped of what it is not shown
 * with, and refuses anything else, however it was named or sent.
 */
export default defineHandler({ param: imagePathSchema })(
  csrf(),
  async (c, { param }) => {
    const image = param.image
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked || !isCommunityImage(image)) return notFound(c)
    const { community } = asked
    const rule = IMAGE_RULES[image].png
    const refuse = () =>
      editPage(
        c,
        {
          community,
          viewer: asked.owner.userId,
          form: editFormOf(community),
          notice: 'image-refused',
        },
        400,
      )
    const declared = Number(c.req.header('Content-Length') ?? 0)
    if (declared > rule.maxBytes + FORM_OVERHEAD_BYTES) return refuse()
    const file = (await c.req.parseBody()).image
    if (!(file instanceof File) || file.size === 0 || file.size > rule.maxBytes)
      return refuse()
    const png = cleanPng(new Uint8Array(await file.arrayBuffer()), rule)
    if (png.kind === 'refused') return refuse()
    await saveCommunityImage(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      // In milliseconds: the time is the picture's version in its address.
      { communityId: community.id, image, bytes: png.bytes, now: Date.now() },
    )
    return c.redirect(backToEdit(community, image), 303)
  },
)
