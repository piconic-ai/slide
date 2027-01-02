import { parseBody } from 'hono/utils/body'
import { parse as parseCookies } from 'hono/utils/cookie'
import type { JWTVerifyGetKey } from 'jose'
import { routeOf } from '@/zero/shared'
import { OWNER_COOKIE, OWNER_SESSION_SECONDS } from '../../src/auth/config'
import { landingOf } from '../../src/auth/landing'
import { carryOf } from '../../src/auth/login-shared-routes'
import {
  ACCESS_TOKEN_HEADER,
  verifyAccessToken,
} from '../../src/operator/access'
import { accessKeys } from '../../src/operator/access-client'
import { contentBaseOf } from '../../src/preview/config'
import { routeOfHost } from '../../src/preview/origin'
import { AUTHOR } from '../sample/people'
import { standReady } from './fill-store'
import { heldBack, SLOW_COVERS, SLOW_SECONDS } from './late-covers'
import type { Sample } from '../sample/sample'
import { signIn } from './session-store'

type App = {
  fetch: (
    request: Request,
    env: Env,
    ctx?: ExecutionContext,
  ) => Response | Promise<Response>
}

/** Shows the place to nobody in particular, as a reader who is not signed in. */
export const AS_READER = '/_as/reader'
/** And as the author of the sample again. */
export const AS_AUTHOR = '/_as/author'
/** What the button of the login page sends. */
const LOGIN = `POST ${routeOf('POST /login')}`
/** When the build that answers was made. Production's Worker sends no such header. */
const BUILD_HEADER = 'X-Preview-Site'
/** Who the place is shown to: the sample its author is signed in to, or `reader`. */
const AS_COOKIE = '__Host-slide_preview_as'
const SLOW_COOKIE = '__Host-slide_preview_slow'

const cookieOf = (pair: string, seconds: number) =>
  `${pair}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`

/** To a page, with these cookies. */
function turnTo(cookies: readonly string[], page = '/') {
  const headers = new Headers({ Location: page, 'Cache-Control': 'no-store' })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 303, headers })
}

/** To a page that finds nobody signed in yet, and so signs the author of the sample in. */
const turnToAuthor = (page?: string) =>
  turnTo([cookieOf(`${AS_COOKIE}=`, 0)], page)

/** Where the form of the login page leads once its sender is signed in. */
async function landingAfter(request: Request) {
  const { to, drop } = carryOf(await parseBody(request))
  return landingOf(to, drop)
}

/** Whether Cloudflare Access let this person through. Without its settings, nobody passes. */
async function passedAccess(
  request: Request,
  env: Env,
  keysOf: (issuer: string) => JWTVerifyGetKey,
  now: number,
) {
  const { ACCESS_TEAM_DOMAIN: issuer, ACCESS_AUD: audience } = env
  if (!issuer || !audience) return false
  const result = await verifyAccessToken(
    request.headers.get(ACCESS_TOKEN_HEADER) ?? undefined,
    { issuer, audience },
    keysOf(issuer),
    Math.floor(now / 1000),
  )
  return result.kind === 'operator'
}

/**
 * The service with a sample of its own, for looking at work before it is released. Only
 * people whom Cloudflare Access lets through reach its pages, and they find themselves
 * signed in as an author of the sample. The hosts of the slides answer as the service
 * answers on them: Access cannot stand before a frame.
 */
export function previewSite(
  app: App,
  sample: Sample,
  keysOf: (issuer: string) => JWTVerifyGetKey = accessKeys,
): App {
  let secret: string | undefined

  async function secretOf(bound: Env, ctx: ExecutionContext | undefined) {
    if (secret) return secret
    const ready = standReady(bound, sample)
    // Goes on when the visitor leaves, or the next one would wait for a claim nobody holds.
    ctx?.waitUntil(ready)
    return (secret = await ready)
  }

  async function signedIn(request: Request, env: Env, now: number) {
    const cookie = await signIn(env.DB, {
      userId: AUTHOR.id,
      secret: env.BETTER_AUTH_SECRET!,
      now,
    })
    const headers = new Headers(request.headers)
    const others = (headers.get('Cookie') ?? '')
      .split(/;\s*/)
      .filter((pair) => pair && !pair.startsWith(`${OWNER_COOKIE}=`))
    headers.set('Cookie', [...others, cookie].join('; '))
    return {
      request: new Request(request, { headers }),
      cookies: [cookie, `${AS_COOKIE}=${sample.madeAt}`].map((pair) =>
        cookieOf(pair, OWNER_SESSION_SECONDS),
      ),
    }
  }

  async function answer(
    request: Request,
    bound: Env,
    ctx: ExecutionContext | undefined,
  ): Promise<Response> {
    const url = new URL(request.url)
    const host = routeOfHost(contentBaseOf(bound), bound.PUBLIC_ORIGIN, url)
    if (host.kind !== 'management') {
      await secretOf(bound, ctx)
      return app.fetch(request, bound, ctx)
    }
    const now = Date.now()
    if (!(await passedAccess(request, bound, keysOf, now)))
      return new Response('Not found', { status: 404 })

    const env = { ...bound, BETTER_AUTH_SECRET: await secretOf(bound, ctx) }
    if (url.pathname === AS_READER)
      return turnTo([
        cookieOf(`${AS_COOKIE}=reader`, OWNER_SESSION_SECONDS),
        cookieOf(`${OWNER_COOKIE}=`, 0),
      ])
    if (url.pathname === AS_AUTHOR) return turnToAuthor()
    // No letter goes out from here, so to ask for a code is enough.
    if (`${request.method} ${url.pathname}` === LOGIN)
      return turnToAuthor(await landingAfter(request))

    const cookies = parseCookies(request.headers.get('Cookie') ?? '')
    const isSlow = cookies[SLOW_COOKIE] !== undefined
    if (url.pathname === SLOW_COVERS)
      return turnTo([cookieOf(`${SLOW_COOKIE}=on`, isSlow ? 0 : SLOW_SECONDS)])
    if (isSlow)
      await new Promise((done) =>
        setTimeout(done, heldBack(url.pathname, Math.random())),
      )
    const as = cookies[AS_COOKIE]
    // A browser asks for a page so, and the router of a page that is open does too.
    const asksForPage = (request.headers.get('Accept') ?? '').includes(
      'text/html',
    )
    if (!asksForPage || as === 'reader' || as === String(sample.madeAt))
      return app.fetch(request, env, ctx)
    // The first page of a visit, or the next one of a visit to the sample before, whose
    // session went with it.
    const visit = await signedIn(request, env, now)
    const response = await app.fetch(visit.request, env, ctx)
    const kept = new Response(response.body, response)
    for (const cookie of visit.cookies)
      kept.headers.append('Set-Cookie', cookie)
    return kept
  }

  return {
    async fetch(request, env, ctx) {
      const response = await answer(request, env, ctx).catch((error) => {
        // Without an answer of this build, the deploy would take it for another Worker's.
        console.error(error)
        return new Response('The sample is not in place', { status: 500 })
      })
      const unlisted = new Response(response.body, response)
      unlisted.headers.set('X-Robots-Tag', 'noindex, nofollow')
      unlisted.headers.set(BUILD_HEADER, new Date(sample.madeAt).toISOString())
      return unlisted
    },
  }
}
