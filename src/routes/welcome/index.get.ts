import { routeOf } from '@/zero/shared'
import { welcomePage } from '../../auth/welcome-pages'
import { defineHandler } from '@/zero/server'
import { readSignupPause } from '../../auth/signup-pause-store'
import { landingOf } from '../../auth/landing'
import { loginQuery } from '../../auth/login-pages'
import { signInState } from '../../auth/owner-session'
import { langOf } from '../../site/lang'
import { carryOf, html, C } from '../../auth/login-shared-routes'

export default defineHandler(async (c) => {
  const state = await signInState(c)
  const carry = carryOf(c.req.query())
  if (state.kind === 'owner')
    return c.redirect(landingOf(carry.to, carry.drop), 303)
  if (state.kind !== 'needs_welcome')
    return c.redirect(routeOf('GET /login') + loginQuery(carry), 303)
  // Someone who signed in before new sign-ups were stopped is told so here.
  const paused = (await readSignupPause(c.env.DB)).kind === 'paused'
  return html(
    c,
    welcomePage(langOf(c), {
      carry,
      ...(paused ? { problem: { paused: true as const } } : {}),
    }),
  )
})
