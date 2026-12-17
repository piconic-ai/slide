import { contentBaseOf } from '../preview/config'
import { matchesIfNoneMatch } from '../preview/etag'
import { deploymentOrigin } from '../preview/origin'
import {
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from '../translations/limits'
import {
  englishImageHeaders,
  englishShotKey,
  englishShotResponse,
  englishShotResult,
  parseEnglishShotPath,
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
type Capture =
  | { kind: 'revoked' }
  | { kind: 'finished'; result: TranslatedShotResult }

function englishMissing(eligibility: 'not-found' | 'denied' = 'not-found') {
  const { reader } = englishShotResponse({ eligibility }, Date.now())
  return new Response(null, reader)
}

function readerResponse(
  key: Awaited<ReturnType<typeof englishShotKey>>,
  result: ReturnType<typeof englishShotResult>,
) {
  const { reader } = englishShotResponse(
    { eligibility: 'eligible', key, result },
    Date.now(),
  )
  return new Response(result.kind === 'shot' ? result.bytes : null, reader)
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
  waitUntil: (work: Promise<unknown>) => void,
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

  const { ownerUserId } = access
  const minimum = reservationOf(limits, {
    ownerUserId,
    sentences: [],
    now: Math.floor(Date.now() / 1000),
  })
  if (!(await hasShotBudget(c.env.DB, minimum)))
    return readerResponse(key, { kind: 'budget-limit' })

  const ctx = executionContext(c)
  const shot = await capture(c.env, target, limits, ownerUserId, (work) =>
    ctx?.waitUntil(work),
  )
  const allowed = await stillEligible(c.env.DB, target, ownerUserId)
  if (!allowed || shot.kind === 'revoked') return englishMissing()
  return readerResponse(key, englishShotResult(shot.result))
}
