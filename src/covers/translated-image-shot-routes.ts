import type { CachedEntrypoints } from '../app/cached-entrypoints'
import { contentBaseOf } from '../preview/config'
import { matchesIfNoneMatch } from '../preview/etag'
import { deploymentOrigin } from '../preview/origin'
import type { Lang } from '../site/i18n'
import {
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from '../translations/limits'
import { keepShot, readKeptShot } from './kept-shot-store'
import { withLocalCoverCache } from './translated-cover-dev-routes'
import {
  checkTranslatedImageShotRange,
  lastingResult,
  translatedImageHeaders,
  translatedImageShotKey,
  translatedImageShotResponse,
  translatedImageShotResult,
  parseTranslatedCoverUrl,
  parseTranslatedImageShotPath,
  readTranslatedImageShotMemo,
  translatedShotBudgetKey,
} from './translated-image-shot'
import {
  translatedImageShotEligibility,
  hasShotBudget,
  type TranslatedImageShotEligibility,
} from './translated-image-shot-store'
import type { CoverContext } from './cover-shared-routes'
import type { SmallCover } from './small-cover-routes'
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

type Key = Awaited<ReturnType<typeof translatedImageShotKey>>
type WaitUntil = (work: Promise<unknown>) => void
type Result =
  | ReturnType<typeof translatedImageShotResult>
  | { kind: 'rate-limit' }
type Capture =
  | { kind: 'revoked' }
  | { kind: 'finished'; result: TranslatedShotResult }

/**
 * The scripts of a list ask for translated covers. Where there is no image the
 * reader hears no-cache, as Chrome would give up the list for a no-store
 * (F53-AC11), which only the cache behind this is told.
 */
function forReader(answer: Response) {
  if (answer.headers.get('Cache-Control') === 'no-store')
    answer.headers.set('Cache-Control', 'no-cache')
  return answer
}

function translatedMissing(eligibility: 'not-found' | 'denied' = 'not-found') {
  const { reader } = translatedImageShotResponse({ eligibility }, Date.now())
  return new Response(null, reader)
}

function internalAnswer(key: Key, result: Result): Response {
  const { reader, cache } = translatedImageShotResponse(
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

async function stillEligible(
  db: D1Database,
  target: ShotTarget,
  owner: string,
) {
  const current = await translatedImageShotEligibility(db, target)
  return current.eligibility === 'eligible' && current.ownerUserId === owner
}

async function capture(
  env: Env,
  target: ShotTarget,
  language: Lang,
  limits: TranslationLimitsOn,
  {
    ownerUserId,
    deckId,
  }: Extract<TranslatedImageShotEligibility, { eligibility: 'eligible' }>,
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
      language,
      limits,
      remainingMs: SHOT_DEADLINE_MS - (Date.now() - start),
      waitUntil,
      translate: async (texts) => {
        if (!(await stillEligible(env.DB, target, ownerUserId))) {
          // A later opt-in cannot authorize this request retroactively.
          revoked = true
          return failedShot
        }
        return translateShotTexts(
          env,
          limits,
          { ownerUserId, deckId, target },
          texts,
          language,
        )
      },
    })
  } catch {
    result = failedShot
  } finally {
    if (browser) await closeBrowser(browser)
  }
  return revoked ? { kind: 'revoked' } : { kind: 'finished', result }
}

/** Another version of a translated cover, to answer with where it is there. */
type Version = (
  source: string,
) => Promise<
  Pick<SmallCover, 'tag' | 'headers' | 'ask'> &
    Readonly<{ answer: (image: Response) => Response }>
>

/** The translated cover that a path names, or one page of the slides (F50-AC319). */
export async function answerTranslatedCoverPath(
  c: CoverContext,
): Promise<Response> {
  // Parse the raw pathname so escaped spellings never reach the lookup.
  const path = new URL(c.req.url).pathname
  const parsed = parseTranslatedImageShotPath(path)
  if (!parsed) return forReader(translatedMissing())
  return answerTranslatedCover(c, parsed)
}

export const answerTranslatedCover = async (
  ...asked: Parameters<typeof translatedCover>
): Promise<Response> => forReader(await translatedCover(...asked))

async function translatedCover(
  c: CoverContext,
  asked: Readonly<{ target: ShotTarget; language: Lang }>,
  versionOf?: Version,
): Promise<Response> {
  const flag: string = c.env.TRANSLATED_COVER_SHOTS
  if (flag !== 'on') return translatedMissing()
  const target = {
    ...asked.target,
    deploymentId: asked.target.deploymentId.toLowerCase(),
  }
  const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
  if (limits.kind === 'off') return translatedMissing()

  const access = await translatedImageShotEligibility(c.env.DB, target)
  if (access.eligibility !== 'eligible')
    return translatedMissing(access.eligibility)
  const key = await translatedImageShotKey(target, asked.language)
  const version = await versionOf?.(key.url)
  const headers = version?.headers ?? translatedImageHeaders(key.etag)
  if (
    matchesIfNoneMatch(c.req.header('If-None-Match'), version?.tag ?? key.tag)
  )
    return c.body(null, 304, headers)
  if (c.req.method === 'HEAD') return c.body(null, 200, headers)

  const said = await version?.ask()
  if (version && said?.kind === 'small') return version.answer(said.image)
  // What the cache of translated covers said is not asked for again.
  if (said?.kind === 'none') return translatedReaderResponse(said.answer, key)
  return fetchTranslatedCover(c, key)
}

async function fetchTranslatedCover(
  c: CoverContext,
  key: Key,
): Promise<Response> {
  const ctx = executionContext(c)
  const entries = ctx?.exports as CachedEntrypoints | undefined
  const cached = entries?.TranslatedCoverShots
  const request = new Request(key.url)
  try {
    const shot = cached
      ? await cached.fetch(request)
      : await takeTranslatedCoverShot(c.env, request, (work) =>
          ctx?.waitUntil(work),
        )
    return await translatedReaderResponse(shot, key)
  } catch {
    // The entrypoint may have already spent the allowance.
    return unavailable(key)
  }
}

function unavailable(key: Key) {
  const result = { kind: 'unavailable', reason: 'failed' } as const
  const input = { eligibility: 'eligible', key, result } as const
  return new Response(
    null,
    translatedImageShotResponse(input, Date.now()).reader,
  )
}

async function translatedReaderResponse(
  shot: Response,
  key: Key,
): Promise<Response> {
  const type = shot.headers.get('Content-Type')
  if (shot.status === 404) return translatedMissing()
  if (shot.status === 200 && type === 'image/jpeg' && shot.body)
    return new Response(shot.body, {
      headers: translatedImageHeaders(key.etag),
    })

  const body = await shot.text()
  if (type === 'application/json') {
    const memo = readTranslatedImageShotMemo(body, Date.now(), key.language)
    if (memo && shot.status === (memo.kind === 'unavailable' ? 503 : 200))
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

export async function takeTranslatedCoverShot(
  env: Env,
  request: Request,
  waitUntil: WaitUntil,
): Promise<Response> {
  const flag: string = env.TRANSLATED_COVER_SHOTS
  if (flag !== 'on' || request.method !== 'GET') return translatedMissing()
  const parsed = await parseTranslatedCoverUrl(request.url)
  const limits = parseTranslationLimits(env.TRANSLATION_LIMITS)
  if (!parsed || limits.kind === 'off') return translatedMissing()
  const { target, key } = parsed
  const answer = withLocalCoverCache(
    env.PUBLIC_ORIGIN,
    key.url,
    key.language,
    () => captureOnMiss(env, target, key, limits, waitUntil),
  )
  // A reader who leaves the list does not take the picture from the next one.
  waitUntil(answer)
  return answer
}

async function captureOnMiss(
  env: Env,
  target: ShotTarget,
  key: Key,
  limits: TranslationLimitsOn,
  waitUntil: WaitUntil,
): Promise<Response> {
  const access = await translatedImageShotEligibility(env.DB, target)
  if (access.eligibility !== 'eligible')
    return translatedMissing(access.eligibility)
  const result =
    (await readKeptShot(env, { target, key })) ??
    (await takeNow(env, target, key, limits, access, waitUntil))
  // The slides may have been withdrawn while it was read, taken or kept.
  const allowed = await stillEligible(env.DB, target, access.ownerUserId)
  if (!allowed || result.kind === 'revoked') return translatedMissing()
  return internalAnswer(key, result)
}

/** Takes the picture if the allowances have room for it, and keeps it. */
async function takeNow(
  env: Env,
  target: ShotTarget,
  key: Key,
  limits: TranslationLimitsOn,
  access: Extract<TranslatedImageShotEligibility, { eligibility: 'eligible' }>,
  waitUntil: WaitUntil,
): Promise<Result | { kind: 'revoked' }> {
  const minimum = reservationOf(limits, {
    ownerUserId: access.ownerUserId,
    sentences: [],
    now: Math.floor(Date.now() / 1000),
  })
  if (!(await hasShotBudget(env.DB, minimum))) return { kind: 'budget-limit' }
  const limiter =
    target.kind === 'cover'
      ? env.TRANSLATED_COVER_SHOT_RATE_LIMITER
      : env.TRANSLATED_PAGE_SHOT_RATE_LIMITER
  const { success } = await limiter.limit({
    key: translatedShotBudgetKey(target, key.language),
  })
  if (!success) return { kind: 'rate-limit' }

  const shot = await capture(
    env,
    target,
    key.language,
    limits,
    access,
    waitUntil,
  )
  if (shot.kind === 'revoked') return shot
  const beyond = checkTranslatedImageShotRange(
    target,
    shot.result.total ?? null,
  )
  if (beyond) return beyond
  const result = translatedImageShotResult(shot.result)
  await keep(env, { target, key, deckId: access.deckId }, result)
  return result
}

/** Keeps what lasts. Without it the picture is taken again when it is asked for. */
async function keep(
  env: Env,
  named: Parameters<typeof keepShot>[1],
  result: ReturnType<typeof translatedImageShotResult>,
) {
  const lasting = lastingResult(result)
  if (!lasting) return
  try {
    await keepShot(env, named, lasting, Math.floor(Date.now() / 1000))
  } catch (error) {
    console.warn('A translated picture was not kept', error)
  }
}
