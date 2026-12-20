import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { readSignupPause } from '../../auth/signup-pause-store'
import { signupModeOf } from '../../auth/signup-mode'
import { landingOf } from '../../auth/landing'
import { loginPage, loginQuery } from '../../auth/login-pages'
import { signInState } from '../../auth/owner-session'
import { langOf } from '../../site/lang'
import { carryOf, html, C } from '../../auth/login-shared-routes'

export default defineHandler(async (c) => {
  const state = await signInState(c)
  const carry = carryOf(c.req.query())
  if (state.kind === 'owner')
    return c.redirect(landingOf(carry.to, carry.drop), 303)
  if (state.kind === 'needs_welcome')
    return c.redirect(routeOf('GET /welcome') + loginQuery(carry), 303)
  return html(
    c,
    loginPage(langOf(c), {
      carry,
      mode: signupModeOf(c.env.OPEN_SIGNUP),
      paused: (await readSignupPause(c.env.DB)).kind === 'paused',
      siteKey: c.env.TURNSTILE_SITE_KEY,
    }),
  )
})
