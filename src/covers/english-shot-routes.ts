import type { CachedEntrypoints } from '../app/cached-entrypoints'
import { contentBaseOf } from '../preview/config'
import { matchesIfNoneMatch } from '../preview/etag'
import { deploymentOrigin } from '../preview/origin'
import {
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from '../translations/limits'
import { withLocalCoverCache } from './english-cover-dev-routes'
import {
  englishCoverShotBudgetKey,
  englishImageHeaders,
  englishShotKey,
  englishShotResponse,
  englishShotResult,
  parseEnglishCoverUrl,
  parseEnglishShotPath,
  readEnglishShotMemo,
} from './english-shot'
import { englishShotEligibility, hasShotBudget } from './english-shot-store'
import type { CoverContext } from './routes'
import {
  closeBrowser,
  launchBrowser,
  openShotPage,
  within,
  type Browser,
} from './serve-routes'
import { SHOT_DEADLINE_MS, type ShotTarget } from './shot'
import { failedShot } from './shot-frame'
import type { TranslatedShotResult } from './translated-shot'
import {
  takeTranslatedShot,
  translateShotTexts,
} from './translated-shot-routes'

type Cover = Extract<ShotTarget, { kind: 'cover' }>
type Key = Awaited<ReturnType<typeof englishShotKey>>
type WaitUntil = (work: Promise<unknown>) => void
type Result = ReturnType<typeof englishShotResult> | { kind: 'rate-limit' }
type Capture =
  | { kind: 'revoked' }
  | { kind: 'finished'; result: TranslatedShotResult }

function englishMissing(eligibility: 'not-found' | 'denied' = 'not-found') {
  const { reader } = englishShotResponse({ eligibility }, Date.now())
  return new Response(null, reader)
}

function internalAnswer(key: Key, result: Result): Response {
  const { reader, cache } = englishShotResponse(
    { eligibility: 'eligible', key, result },
    Date.now(),
  )
  return cache ? new Response(cache.body, cache) : new Response(null, reader)
}

function executionContext(c: CoverContext) {
  try {
    return c.executionCtx
  } catch {
    // Hono throws on access when tests omit the execution context.
    return undefined
  }
}

async function stillEligible(db: D1Database, target: Cover, owner: string) {
  const current = await englishShotEligibility(db, target)
  return current.eligibility === 'eligible' && current.ownerUserId === owner
}

async function capture(
  env: Env,
  target: Cover,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  waitUntil: WaitUntil,
): Promise<Capture> {
  const base = contentBaseOf(env)
  if (!base) return { kind: 'finished', result: failedShot }
  let browser: Browser | undefined
  let revoked = false
  let result: TranslatedShotResult
  try {
    browser = await launchBrowser(env.BROWSER)
    const start = Date.now()
    const page = await within(openShotPage(browser), SHOT_DEADLINE_MS)
    result = await takeTranslatedShot(page, {
      viewer: env.PUBLIC_ORIGIN,
      deck: deploymentOrigin(base, target.deploymentId),
      target,
      limits,
      remainingMs: SHOT_DEADLINE_MS - (Date.now() - start),
      waitUntil,
      translate: async (texts) => {
        if (!(await stillEligible(env.DB, target, ownerUserId))) {
          // A later opt-in cannot authorize this request retroactively.
          revoked = true
          return failedShot
        }
        return translateShotTexts(env, limits, ownerUserId, texts)
      },
    })
  } catch {
    result = failedShot
  } finally {
    if (browser) await closeBrowser(browser)
  }
  return revoked ? { kind: 'revoked' } : { kind: 'finished', result }
}

export async function answerEnglishCover(c: CoverContext): Promise<Response> {
  const flag: string = c.env.ENGLISH_COVER_SHOTS
  if (flag !== 'on') return englishMissing()
  // Parse the raw pathname so escaped spellings never reach the lookup.
  const path = new URL(c.req.url).pathname
  const parsed = parseEnglishShotPath(path)
  if (parsed?.target.kind !== 'cover') return englishMissing()
  const target: Cover = {
    kind: 'cover',
    deploymentId: parsed.target.deploymentId.toLowerCase(),
  }
  const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
  if (limits.kind === 'off') return englishMissing()

  const access = await englishShotEligibility(c.env.DB, target)
  if (access.eligibility !== 'eligible')
    return englishMissing(access.eligibility)
  const key = await englishShotKey(target)
  const headers = englishImageHeaders(key.etag)
  if (matchesIfNoneMatch(c.req.header('If-None-Match'), key.tag))
    return c.body(null, 304, headers)
  if (c.req.method === 'HEAD') return c.body(null, 200, headers)

  return fetchEnglishCover(c, key)
}

async function fetchEnglishCover(c: CoverContext, key: Key): Promise<Response> {
  const ctx = executionContext(c)
  const entries = ctx?.exports as CachedEntrypoints | undefined
  const cached = entries?.EnglishCoverShots
  const request = new Request(key.url)
  try {
    const shot = cached
      ? await cached.fetch(request)
      : await takeEnglishCoverShot(c.env, request, (work) =>
          ctx?.waitUntil(work),
        )
    return await englishReaderResponse(shot, key)
  } catch {
    // The entrypoint may have already spent the allowance.
    return unavailable(key)
  }
}

function unavailable(key: Key) {
  const result = { kind: 'unavailable', reason: 'failed' } as const
  const input = { eligibility: 'eligible', key, result } as const
  return new Response(null, englishShotResponse(input, Date.now()).reader)
}

async function englishReaderResponse(
  shot: Response,
  key: Key,
): Promise<Response> {
  const type = shot.headers.get('Content-Type')
  if (shot.status === 404) return englishMissing()
  if (shot.status === 200 && type === 'image/jpeg' && shot.body)
    return new Response(shot.body, { headers: englishImageHeaders(key.etag) })

  const body = await shot.text()
  if (type === 'application/json') {
    const memo = readEnglishShotMemo(body, Date.now())
    if (
      memo &&
      memo.kind !== 'total' &&
      shot.status === (memo.kind === 'unavailable' ? 503 : 200)
    )
      return new Response(null, memo.reader)
  }
  if (
    shot.status === 503 &&
    !type &&
    !body &&
    shot.headers.get('Cache-Control') === 'no-store'
  ) {
    const retry = shot.headers.get('Retry-After')
    if (retry === null) return internalAnswer(key, { kind: 'budget-limit' })
    if (retry === '60') return internalAnswer(key, { kind: 'rate-limit' })
  }
  return unavailable(key)
}

export async function takeEnglishCoverShot(
  env: Env,
  request: Request,
  waitUntil: WaitUntil,
): Promise<Response> {
  const flag: string = env.ENGLISH_COVER_SHOTS
  if (flag !== 'on' || request.method !== 'GET') return englishMissing()
  const parsed = await parseEnglishCoverUrl(request.url)
  const limits = parseTranslationLimits(env.TRANSLATION_LIMITS)
  if (!parsed || limits.kind === 'off') return englishMissing()
  return withLocalCoverCache(env.PUBLIC_ORIGIN, parsed.key.url, () =>
    captureOnMiss(env, parsed.target, parsed.key, limits, waitUntil),
  )
}

async function captureOnMiss(
  env: Env,
  target: Cover,
  key: Key,
  limits: TranslationLimitsOn,
  waitUntil: WaitUntil,
): Promise<Response> {
  const access = await englishShotEligibility(env.DB, target)
  if (access.eligibility !== 'eligible')
    return englishMissing(access.eligibility)
  const { ownerUserId } = access
  const minimum = reservationOf(limits, {
    ownerUserId,
    sentences: [],
    now: Math.floor(Date.now() / 1000),
  })
  if (!(await hasShotBudget(env.DB, minimum)))
    return internalAnswer(key, { kind: 'budget-limit' })
  const { success } = await env.ENGLISH_COVER_SHOT_RATE_LIMITER.limit({
    key: englishCoverShotBudgetKey(target.deploymentId),
  })
  if (!success) return internalAnswer(key, { kind: 'rate-limit' })

  const shot = await capture(env, target, limits, ownerUserId, waitUntil)
  const allowed = await stillEligible(env.DB, target, ownerUserId)
  if (!allowed || shot.kind === 'revoked') return englishMissing()
  return internalAnswer(key, englishShotResult(shot.result))
}
