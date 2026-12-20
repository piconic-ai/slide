import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { externalStickyReturn } from '../../../share/external-return'
import { returnToShare, stickyReturnPath } from '../../../share/path'

export default defineHandler((c) => {
  const back = stickyReturnPath(c.req.query('slide') ?? '')
  const to = externalStickyReturn(back) ? back : returnToShare(back)
  return c.redirect(routeOf('GET /login', { query: { to } }), 303)
})
