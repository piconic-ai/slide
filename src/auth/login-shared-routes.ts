import { servicePage } from '../site/service-page'
import { html as markup } from 'hono/html'
import type { Context, MiddlewareHandler } from 'hono'
import { isInvited } from './invites-store'
import { isRegistered } from './registered-store'
import type { Standing } from './signup-mode'
import { externalStickyReturn } from '../share/external-return'
import { loginPage, loginPolicy, type Carry } from './login-pages'

export type C = Context<{ Bindings: Env }>

export const now = () => Math.floor(Date.now() / 1000)

export const noStore: MiddlewareHandler = async (c, next) => {
  await next()
  c.header('Cache-Control', 'private, no-store')
  c.header('Referrer-Policy', 'no-referrer')
}

/** Where a sign-in goes on from `to` and `drop`, which anyone can write. */
export const carryOf = (fields: Readonly<Record<string, unknown>>): Carry => {
  const to = typeof fields.to === 'string' ? fields.to : undefined
  const drop = typeof fields.drop === 'string' ? fields.drop : undefined
  return {
    ...(to ? { to: to.slice(0, externalStickyReturn(to) ? 2048 : 300) } : {}),
    ...(drop ? { drop: drop.slice(0, 64) } : {}),
  }
}

export const html = async (
  c: C,
  page: ReturnType<typeof loginPage>,
  status = 200,
) =>
  c.html(
    await servicePage(c, page.title, page.body, 'narrow', {
      pageClass: 'login-page',
      account: page.account,
      head: markup`<meta name="robots" content="noindex" />`,
    }),
    status as 200,
    {
      'Content-Security-Policy': loginPolicy(Boolean(c.env.TURNSTILE_SITE_KEY)),
    },
  )

export const waitUntilOf = (c: C) => {
  try {
    const context = c.executionCtx
    return (promise: Promise<unknown>) => context.waitUntil(promise)
  } catch {
    // No execution context (tests, local tooling): the work is awaited.
    return undefined
  }
}

/** Runs work that need not delay the answer after it where the platform allows, else before it. */
export const later = (c: C, work: Promise<unknown>) => {
  const wait = waitUntilOf(c)
  return wait ? void wait(work) : work
}

/**
 * What is known of an address: both questions are always asked, so the work
 * does not depend on the answers.
 */
export async function standingOf(env: Env, address: string): Promise<Standing> {
  const [invited, registered] = await Promise.all([
    isInvited(env.DB, address),
    isRegistered(env.DB, address),
  ])
  return { invited, registered }
}
