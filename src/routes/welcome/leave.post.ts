import { routeOf } from '@/zero/shared'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { deleteCookie } from 'hono/cookie'
import { leaveBeforeSignup } from '../../auth/signup-store'
import { OWNER_COOKIE } from '../../auth/config'
import { landingOf } from '../../auth/landing'
import { signInState } from '../../auth/owner-session'
import { carryOf } from '../../auth/login-shared-routes'

/**
 * Leaving before signing up (F28-AC64): deletes what this person's sign-in
 * made (their address, their sessions, their code), takes the cookie off the
 * browser and goes to the top page. It acts only on the signed-in person
 * and only while they have no account; the operator's invitation stays.
 */
export default defineHandler(csrf(), async (c) => {
  const state = await signInState(c)
  // Someone with an account has nothing to leave: their session and cookie
  // stay together, and they go where they were going.
  if (state.kind === 'owner') {
    const carry = carryOf(await c.req.parseBody())
    return c.redirect(landingOf(carry.to, carry.drop), 303)
  }
  if (state.kind === 'needs_welcome')
    await leaveBeforeSignup(c.env.DB, state.userId)
  deleteCookie(c, OWNER_COOKIE, { path: '/', secure: true })
  return c.redirect(routeOf('GET /'), 303)
})
