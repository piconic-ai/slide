import { createFactory } from 'hono/factory'
import { contentBaseOf } from '../../preview/config'
import { mayAnswerEviction } from '../../offline/fetch-metadata'
import {
  managementEvictPage,
  managementEvictPolicy,
} from '../../offline/evict-pages'

type EvictEnv = {
  Bindings: Env
  Variables: { framedBySelf?: boolean }
}

// The handler sets framedBySelf for the site headers middleware.
const { defineHandler } = createFactory<EvictEnv>()

export default defineHandler((c) => {
  const base = contentBaseOf(c.env)
  // Only the viewer's frame of this site clears: a link to this page does nothing.
  const framed = mayAnswerEviction(
    {
      dest: c.req.header('Sec-Fetch-Dest'),
      site: c.req.header('Sec-Fetch-Site'),
    },
    ['same-origin', 'same-site'],
  )
  if (!base || !framed) return c.text('Not found', 404)
  c.header('Content-Security-Policy', managementEvictPolicy(base))
  c.header('Cache-Control', 'no-store')
  c.header('X-Robots-Tag', 'noindex')
  c.set('framedBySelf', true)
  return c.html(managementEvictPage(base.origin))
})
