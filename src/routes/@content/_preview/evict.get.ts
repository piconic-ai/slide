import { randomToken } from '../../../auth/owner-session'
import { evictPage, evictPagePolicy } from '../../../offline/evict-pages'
import { mayAnswerEviction } from '../../../offline/fetch-metadata'
import { defineHandler } from '../../../preview/content-shared-routes'

export default defineHandler((c) => {
  // Only a frame clears: a link to this page does nothing.
  if (
    !mayAnswerEviction(
      {
        dest: c.req.header('Sec-Fetch-Dest'),
        site: c.req.header('Sec-Fetch-Site'),
      },
      null,
    )
  )
    return c.text('Not found', 404)
  const nonce = randomToken()
  const viewer = new URL(c.env.PUBLIC_ORIGIN).origin
  c.header('Content-Security-Policy', evictPagePolicy(viewer, nonce))
  c.header('Cache-Control', 'no-store')
  return c.html(evictPage(viewer, nonce))
})
