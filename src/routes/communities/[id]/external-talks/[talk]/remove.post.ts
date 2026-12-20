import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { readLinkPage } from '../../../../../links/link-page-resolution-store'
import { profilePath } from '../../../../../share/path'
import { removeExternalTalk } from '../../../../../communities/external-talk-store'
import {
  defineHandler,
  ExternalEnv,
  rowGuard,
  rowBack,
} from '../../../../../communities/external-talk-shared-routes'

export default defineHandler(csrf(), rowGuard, async (c) => {
  if (!(await removeExternalTalk(c.env.DB, c.get('target'))))
    return c.notFound()
  const back = rowBack(c)
  if (back.startsWith(routeOf('GET /link') + '/')) {
    const page = await readLinkPage(
      c.env.DB,
      back.slice((routeOf('GET /link') + '/').length),
      async () => c.get('editor').owner.userId,
    )
    if (page.kind !== 'shown')
      return c.redirect(profilePath(c.get('editor').community.handle), 303)
  }
  return c.redirect(back, 303)
})
