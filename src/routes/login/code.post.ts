import { routeOf } from '@/zero/shared'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { authVerification } from '../../db/auth-schema'
import { normalizeAddress } from '../../mail/address'
import { createAuth, authSecret } from '../../auth/auth-store'
import { addInvite } from '../../auth/invites-store'
import { readSignupPause } from '../../auth/signup-pause-store'
import {
  admitsSignIn,
  OPEN_SIGNUP_INVITER,
  signupModeOf,
} from '../../auth/signup-mode'
import { codePage, loginQuery } from '../../auth/login-pages'
import { CODE_ATTEMPTS, parseLoginCodeLimits } from '../../auth/login-policy'
import { tryRecordRequest } from '../../auth/login-request-store'
import { loginKeys } from '../../auth/login-keys'
import { langOf } from '../../site/lang'
import { recordFrom } from '../../metrics/record-routes'
import {
  carryOf,
  html,
  C,
  now,
  standingOf,
} from '../../auth/login-shared-routes'

const verificationKey = (email: string) => `sign-in-otp-${email}`

/** How many wrong tries the code at this address has left, if it still lives. */
async function triesLeft(database: D1Database, email: string) {
  const row = await drizzle(database)
    .select({ value: authVerification.value })
    .from(authVerification)
    .where(eq(authVerification.identifier, verificationKey(email)))
    .get()
  if (!row) return null
  const used = Number(row.value.slice(row.value.lastIndexOf(':') + 1))
  return Number.isInteger(used) ? Math.max(0, CODE_ATTEMPTS - used) : null
}

export default defineHandler(csrf(), async (c) => {
  const lang = langOf(c)
  const form = await c.req.parseBody()
  const carry = carryOf(form)
  const email = normalizeAddress(form.email)
  const code = String(form.code ?? '').trim()
  const auth = createAuth(c.env)
  if (!email || !auth)
    return c.redirect(routeOf('GET /login') + loginQuery(carry), 303)
  const paused = (await readSignupPause(c.env.DB)).kind === 'paused'
  const retry = async (status: number) => {
    recordFrom(c, { name: 'login_code_entered', outcome: 'rejected' })
    // No code left to try (used up, expired, or never asked for) reads the
    // same for every address.
    const left = await triesLeft(c.env.DB, email)
    const problem =
      left === null || left === 0
        ? ({ kind: 'dead' } as const)
        : ({ kind: 'wrong', left } as const)
    return html(
      c,
      codePage(lang, {
        carry,
        email,
        problem,
        paused,
        siteKey: c.env.TURNSTILE_SITE_KEY,
      }),
      status,
    )
  }
  const limits = parseLoginCodeLimits(c.env.LOGIN_CODE_LIMITS)
  const secret = authSecret(c.env)
  const at = now()
  // Tries at entering a code are counted per address, right or wrong, so no
  // one can keep guessing across fresh codes (each code takes only 5).
  if (
    !secret ||
    !(await tryRecordRequest(c.env.DB, {
      kind: 'attempt',
      keys: await loginKeys(secret, email, null),
      now: at,
      windowSeconds: limits.windowSeconds,
      perAddress: limits.attemptsPerAddress,
      perSource: null,
      perTotal: null,
    }))
  )
    return retry(429)
  // The code is checked for every address alike, without signing anyone in:
  // an address that is not invited has a code no one received and fails the
  // same way, and one that was taken off the invitations since never gets a
  // user or a session row, even with the right code.
  const checked = await auth.api.checkVerificationOTP({
    body: { email, otp: code, type: 'sign-in' },
    asResponse: true,
  })
  // Better Auth checks the code first, and then says whether the user exists.
  // A first-time person has no user yet, which is not a wrong code.
  const rightCode =
    checked.ok ||
    ((await checked.json().catch(() => null)) as { code?: string } | null)
      ?.code === 'USER_NOT_FOUND'
  if (!rightCode) return retry(400)
  const standing = await standingOf(c.env, email)
  const { invited } = standing
  if (
    !admitsSignIn({ mode: signupModeOf(c.env.OPEN_SIGNUP), paused }, standing)
  )
    return retry(400)
  const response = await auth.api.signInEmailOTP({
    body: { email, otp: code },
    // Only the agent, which the session turns into the device's name.
    headers: new Headers({ 'user-agent': c.req.header('user-agent') ?? '' }),
    asResponse: true,
  })
  if (!response.ok) return retry(400)
  // Signing up while sign-up is open: the person joins the invitation list,
  // under the service's own name, so that every later check of "may this
  // person act" is the one it always was, and so that they stay when sign-up
  // is closed again (F42-AC4). It goes with the address's user row.
  if (!invited)
    await addInvite(c.env.DB, {
      email,
      invitedBy: OPEN_SIGNUP_INVITER,
      now: at,
    })
  for (const cookie of response.headers.getSetCookie())
    c.header('Set-Cookie', cookie, { append: true })
  recordFrom(c, { name: 'login_code_entered', outcome: 'accepted' })
  // The welcome page sends someone who already has a handle on at once.
  return c.redirect(routeOf('GET /welcome') + loginQuery(carry), 303)
})
