import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { checkHandle } from '../../../../auth/handle-rules'
import { addCommunityAdmin } from '../../../../communities/admin-store'
import {
  communityPathSchema,
  adminRequest,
  AppEnv,
  communityIdOf,
  notFound,
  backToEdit,
} from '../../../../communities/edit-shared-routes'

/** Makes the person a handle names an admin too (F30-AC27). */
export default defineHandler({ param: communityPathSchema })(
  csrf(),
  async (c, { param }) => {
    const asked = await adminRequest(c, communityIdOf(param.id))
    if (!asked) return notFound(c)
    const typed = (await c.req.parseBody()).handle
    const handle = checkHandle(
      typeof typed === 'string'
        ? typed.trim().replace(/^@/u, '').toLowerCase()
        : '',
    )
    const result =
      handle.kind === 'refused'
        ? 'no_person'
        : await addCommunityAdmin(c.env.DB, {
            communityId: asked.community.id,
            handle: handle.handle,
            now: Math.floor(Date.now() / 1000),
          })
    const notice = {
      added: 'admin-added',
      already: 'admin-already',
      no_person: 'admin-unknown',
    } as const
    return c.redirect(backToEdit(asked.community, notice[result]), 303)
  },
)
