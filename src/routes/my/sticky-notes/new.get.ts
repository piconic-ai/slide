import { defineHandler } from '@/zero/server'
import { externalStickyReturn } from '../../../share/external-return'
import { returnToShare, stickyReturnPath } from '../../../share/path'

export default defineHandler((c) => {
  const back = stickyReturnPath(c.req.query('slide') ?? '')
  const to = externalStickyReturn(back) ? back : returnToShare(back)
  return c.redirect('/login?to=' + encodeURIComponent(to), 303)
})
