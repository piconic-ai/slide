import { parse as parseCookies } from 'hono/utils/cookie'
import type { JWTVerifyGetKey } from 'jose'
import { OWNER_COOKIE, OWNER_SESSION_SECONDS } from '../../src/auth/config'
import {
  ACCESS_TOKEN_HEADER,
  verifyAccessToken,
} from '../../src/operator/access'
import { accessKeys } from '../../src/operator/access-client'
import { contentBaseOf } from '../../src/preview/config'
import { routeOfHost } from '../../src/preview/origin'
import { AUTHOR } from '../sample/people'
import { standReady } from './fill-store'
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
/** Who the place is shown to: the sample its author is signed in to, or `reader`. */
const AS_COOKIE = '__Host-slide_preview_as'

const cookieOf = (pair: string, seconds: number) =>
  `${pair}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Lax`

/** To the top page, with these cookies. */
function turnTo(cookies: readonly string[]) {
  const headers = new Headers({ Location: '/', 'Cache-Control': 'no-store' })
  for (const cookie of cookies) headers.append('Set-Cookie', cookie)
  return new Response(null, { status: 302, headers })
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
    if (host.kind !== 'management') return app.fetch(request, bound, ctx)
    const now = Date.now()
    if (!(await passedAccess(request, bound, keysOf, now)))
      return new Response('Not found', { status: 404 })

    secret ??= await standReady(bound, sample)
    const env = { ...bound, BETTER_AUTH_SECRET: secret }
    if (url.pathname === AS_READER)
      return turnTo([
        cookieOf(`${AS_COOKIE}=reader`, OWNER_SESSION_SECONDS),
        cookieOf(`${OWNER_COOKIE}=`, 0),
      ])
    if (url.pathname === AS_AUTHOR)
      return turnTo([cookieOf(`${AS_COOKIE}=`, 0)])

    const as = parseCookies(request.headers.get('Cookie') ?? '')[AS_COOKIE]
    const opensPage = request.headers.get('Sec-Fetch-Mode') === 'navigate'
    const isSettled =
      as === undefined
        ? !opensPage
        : as === 'reader' || as === String(sample.madeAt)
    if (isSettled) return app.fetch(request, env, ctx)
    // The first page of a visit, or whatever a page that was open asks for once a new
    // sample is in place: the session it knows went with the sample before.
    const visit = await signedIn(request, env, now)
    const response = await app.fetch(visit.request, env, ctx)
    const kept = new Response(response.body, response)
    for (const cookie of visit.cookies)
      kept.headers.append('Set-Cookie', cookie)
    return kept
  }

  return {
    async fetch(request, env, ctx) {
      const response = await answer(request, env, ctx)
      const unlisted = new Response(response.body, response)
      unlisted.headers.set('X-Robots-Tag', 'noindex, nofollow')
      return unlisted
    },
  }
}
