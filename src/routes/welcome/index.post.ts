import { routeOf } from '@/zero/shared'
import { welcomePage, type WelcomeProblem } from '../../auth/welcome-pages'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { INTENDED_503_HEADER } from '../../alerts/response-log'
import { checkDisplayName } from '../../auth/display-name'
import { checkHandle } from '../../auth/handle-rules'
import { createAccount } from '../../auth/accounts-store'
import { handleAvailability } from '../../handles/store'
import { readSignupPause } from '../../auth/signup-pause-store'
import { landingOf } from '../../auth/landing'
import { loginQuery } from '../../auth/login-pages'
import { reportSignupSurge } from '../../alerts/signup-alert-routes'
import { signInState } from '../../auth/owner-session'
import { langOf } from '../../site/lang'
import {
  carryOf,
  html,
  C,
  now,
  later,
  waitUntilOf,
} from '../../auth/login-shared-routes'

export default defineHandler(csrf(), async (c) => {
  const state = await signInState(c)
  const form = await c.req.parseBody()
  const carry = carryOf(form)
  if (state.kind === 'owner')
    return c.redirect(landingOf(carry.to, carry.drop), 303)
  if (state.kind !== 'needs_welcome')
    return c.redirect(routeOf('GET /login') + loginQuery(carry), 303)
  const lang = langOf(c)
  const handleText = typeof form.handle === 'string' ? form.handle.trim() : ''
  const typedName = typeof form.name === 'string' ? form.name : ''
  const name = checkDisplayName(form.name)
  const checked = checkHandle(handleText)
  // The box on the page is only a convenience: the service asks for the
  // agreement itself, and no account is made without it.
  const agreed = form.terms === 'on'
  const problem = {
    ...(agreed ? {} : { terms: true as const }),
    ...(checked.kind === 'refused' ? { handle: checked.reason } : {}),
    ...(name.kind === 'refused' ? { name: name.reason } : {}),
  }
  const show = (shown: WelcomeProblem, status: number) =>
    html(
      c,
      welcomePage(lang, {
        carry,
        handle: handleText.slice(0, 80),
        displayName: typedName.slice(0, 200),
        problem: shown,
      }),
      status,
    )
  // An account is a new sign-up: while they are stopped, none is made, however
  // far the person got (F42-AC12). The answer is meant, not a fault.
  if ((await readSignupPause(c.env.DB)).kind === 'paused') {
    c.header(INTENDED_503_HEADER, 'signup_paused')
    return show({ paused: true }, 503)
  }
  if (!agreed || checked.kind !== 'valid' || name.kind !== 'valid')
    return show(problem, 400)
  const at = now()
  const availability = await handleAvailability(c.env.DB, checked.handle, at)
  if (availability !== 'available') return show({ handle: availability }, 409)
  const result = await createAccount(c.env.DB, {
    userId: state.userId,
    handle: checked.handle,
    displayName: name.name,
    now: at,
  })
  if (result === 'handle_taken') return show({ handle: 'taken' }, 409)
  if (result === 'handle_held') return show({ handle: 'held' }, 409)
  // They left, or were swept, while the form was open: nobody is signed in.
  if (result === 'no_user')
    return c.redirect(routeOf('GET /login') + loginQuery(carry), 303)
  // A surge of new sign-ups is told to the operator at once (F42-AC10).
  if (result === 'created') await later(c, reportSignupSurge(c.env))
  return c.redirect(landingOf(carry.to, carry.drop), 303)
})
