import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { isCommunityImage } from '../../../../communities/image-policy'
import { removeCommunityImage } from '../../../../communities/image-store'
import {
  imagePathSchema,
  communityPathSchema,
  adminRequest,
  AppEnv,
  communityIdOf,
  notFound,
  backToEdit,
} from '../../../../communities/edit-shared-routes'

export const constraints = { image: '(?:logo|cover)' }

/** Back to the initial, or to the default pattern (F30-AC31). */
export default defineHandler({ param: imagePathSchema })(
  csrf(),
  async (c, { param }) => {
    const image = param.image
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked || !isCommunityImage(image)) return notFound(c)
    await removeCommunityImage(
      { database: c.env.DB, bucket: c.env.UPLOADS },
      { communityId: asked.community.id, image },
    )
    return c.redirect(
      backToEdit(asked.community, `${image}-removed` as const),
      303,
    )
  },
)
