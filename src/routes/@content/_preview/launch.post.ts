import { routeOf } from '@/zero/shared'
import { setCookie } from 'hono/cookie'
import {
  defineHandler,
  now,
  tokenSchema,
} from '../../../preview/content-shared-routes'
import { FRAME_SESSION_SECONDS } from '../../../preview/lifetime'
import {
  launchedFrame,
  launchedFramePolicy,
  PREVIEW_COOKIE,
  reopenPage,
} from '../../../preview/pages'
import { consumeLaunch } from '../../../preview/store'
import { langOf } from '../../../site/lang'

export default defineHandler(async (c) => {
  // Only the viewer's frame opens slides as their author: the session is
  // a cookie for that frame alone.
  if (c.req.header('Sec-Fetch-Dest') !== 'iframe')
    return c.text('Not found', 404)
  const form = await c.req.parseBody().catch(() => ({}))
  const token = tokenSchema.safeParse('token' in form ? form.token : undefined)
  const session =
    token.success &&
    (await consumeLaunch(c.env.DB, {
      token: token.data,
      deploymentId: c.get('deploymentId'),
      now: now(),
    }))
  if (!session)
    return c.html(
      reopenPage(
        new URL(routeOf('GET /my/slides'), c.env.PUBLIC_ORIGIN).href,
        langOf(c),
      ),
      403,
    )
  setCookie(c, PREVIEW_COOKIE, session, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'None',
    partitioned: true,
    maxAge: FRAME_SESSION_SECONDS,
  })
  const page = /^[1-9][0-9]{0,3}$/.exec(c.req.query('page') ?? '')?.[0]
  const target = page ? `/#${page}` : '/'
  c.header(
    'Content-Security-Policy',
    launchedFramePolicy(new URL(c.env.PUBLIC_ORIGIN).origin),
  )
  return c.html(launchedFrame(target))
})
