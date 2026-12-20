import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { loginCodeMail } from '../../mail/login-code-mail'
import { normalizeAddress } from '../../mail/address'
import { mailerOf } from '../../mail/mailer-routes'
import { reportLoginMailFailure } from '../../alerts/login-mail-routes'
import { INTENDED_503_HEADER } from '../../alerts/response-log'
import { createAuth, authSecret } from '../../auth/auth-store'
import { readSignupPause } from '../../auth/signup-pause-store'
import { admitsSignIn, signupModeOf } from '../../auth/signup-mode'
import { codePage, loginPage } from '../../auth/login-pages'
import { decideSend, parseLoginCodeLimits } from '../../auth/login-policy'
import { readRequests, tryRecordRequest } from '../../auth/login-request-store'
import { reportMailFlood } from '../../alerts/signup-alert-routes'
import { verifyTurnstile } from '../../auth/turnstile-client'
import { loginKeys } from '../../auth/login-keys'
import { langOf } from '../../site/lang'
import type { Lang } from '../../site/i18n'
import { dayTimeFormats } from '../../share/dates'
import { recordFrom } from '../../metrics/record-routes'
import {
  carryOf,
  html,
  C,
  now,
  later,
  waitUntilOf,
  standingOf,
} from '../../auth/login-shared-routes'

/**
 * Turnstile is all or nothing: a secret without a site key (or the other way
 * round) is a mistake, and so is a real mail service without it. The check
 * is skipped only where neither is set and no real mail goes out.
 */
function turnstileReady(env: Env): boolean {
  const both = Boolean(env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY)
  const neither = !env.TURNSTILE_SECRET && !env.TURNSTILE_SITE_KEY
  const realMail = Boolean(
    env.MAIL_API_TOKEN && env.MAIL_ACCOUNT_ID && env.MAIL_FROM,
  )
  return both || (neither && !realMail)
}

const timeOf = (seconds: number, lang: Lang) =>
  dayTimeFormats[lang].format(seconds * 1000)

/**
 * Asks for a code. The answer is the same page whether or not the address
 * is invited (F28-AC7), and the work that differs, the mail itself, runs
 * after the answer where the platform allows (F28-AC9).
 */
export default defineHandler(csrf(), async (c) => {
  const lang = langOf(c)
  const form = await c.req.parseBody()
  const carry = carryOf(form)
  const typed = typeof form.email === 'string' ? form.email : ''
  const email = normalizeAddress(typed)
  const mode = signupModeOf(c.env.OPEN_SIGNUP)
  // Read before anything else is answered, so that every answer of this
  // request says the same to everyone (F42-AC14).
  const paused = (await readSignupPause(c.env.DB)).kind === 'paused'
  const again = (
    problem: Parameters<typeof loginPage>[1]['problem'],
    status: number,
  ) =>
    html(
      c,
      loginPage(lang, {
        carry,
        email: typed.slice(0, 254),
        problem,
        mode,
        paused,
        siteKey: c.env.TURNSTILE_SITE_KEY,
      }),
      status,
    )
  if (!email) return again({ kind: 'invalid_email' }, 400)
  const secret = authSecret(c.env)
  const mailer = mailerOf(c.env)
  if (!secret || !mailer || !turnstileReady(c.env)) {
    // Login not being set up is an answer the service means to give, not a
    // fault the 5xx alert should count.
    c.header(INTENDED_503_HEADER, 'not_configured')
    return again({ kind: 'not_configured' }, 503)
  }
  const ip = c.req.header('CF-Connecting-IP') ?? null
  if (c.env.TURNSTILE_SECRET) {
    const token = String(form['cf-turnstile-response'] ?? '')
    if (!(await verifyTurnstile(c.env.TURNSTILE_SECRET, token, ip)))
      return again({ kind: 'bot_failed' }, 400)
  }
  const limits = parseLoginCodeLimits(c.env.LOGIN_CODE_LIMITS)
  const at = now()
  const keys = await loginKeys(secret, email, ip)
  // Counting and recording are one statement, so requests that arrive
  // together cannot all pass a limit that only one of them fits under.
  const recorded = await tryRecordRequest(c.env.DB, {
    kind: 'send',
    keys,
    now: at,
    windowSeconds: limits.windowSeconds,
    perAddress: limits.perAddress,
    perSource: limits.perSource,
    perTotal: limits.total,
  })
  // At 80% of the total cap, and at the cap, the operator is told (F42-AC27);
  // with no total cap set, this does nothing.
  await later(c, reportMailFlood(c.env))
  if (!recorded) {
    const decision = decideSend(
      limits,
      at,
      await readRequests(
        c.env.DB,
        'send',
        keys,
        at - limits.windowSeconds,
        limits.total,
      ),
    )
    const retryAt = decision.kind === 'limited' ? decision.retryAt : at + 60
    c.header('Retry-After', String(Math.max(1, retryAt - at)))
    // The total cap speaks the same way to everyone, whatever address was
    // typed: it says nothing of who is registered (F42-AC26).
    return decision.kind === 'limited' && decision.scope === 'total'
      ? again({ kind: 'busy' }, 429)
      : again({ kind: 'limited', retryAt: timeOf(retryAt, lang) }, 429)
  }
  const auth = createAuth(c.env, {
    waitUntil: waitUntilOf(c),
    async onCode(to, code) {
      try {
        // The same work for every address; only one that is admitted is
        // mailed: an invited one, or any one while sign-up is open, and,
        // while new sign-ups are stopped, only a registered one.
        const standing = await standingOf(c.env, to)
        if (admitsSignIn({ mode, paused }, standing)) {
          await mailer(loginCodeMail(to, code, lang))
          recordFrom(c, { name: 'login_code_sent' })
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            event: 'login_code_unsent',
            name: error instanceof Error ? error.name : 'unknown',
          }),
        )
        // Enough of these within the hour is told to the operator (F39-AC1).
        await reportLoginMailFailure(c.env)
      }
    },
  })
  await auth?.api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
  return html(
    c,
    codePage(lang, {
      carry,
      email,
      paused,
      siteKey: c.env.TURNSTILE_SITE_KEY,
    }),
  )
})
