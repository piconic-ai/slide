import { z } from 'zod'
import { weakEtag } from '../preview/etag'
import { isLang, LANGS, type Lang } from '../site/i18n'
import { TRANSLATION_VERSION } from '../translations/prompt'
import { hexDigest } from '../uploads/stored-objects'
import {
  parseCoverFile,
  parsePageFile,
  shotHeaders,
  shotUrl,
  type ShotTarget,
} from './shot'
import type { TranslatedShotResult } from './translated-shot'

/** Pass the raw path before percent decoding or normalization. */
export function parseTranslatedImageShotPath(path: string) {
  const prefix = '/covers/'
  if (!path.startsWith(prefix)) return null
  const [language, first, file, ...rest] = path.slice(prefix.length).split('/')
  if (!isLang(language) || !first || rest.length) return null
  const target =
    file === undefined ? parseCoverFile(first) : parsePageFile(first, file)
  return target && { target, language }
}

const TRANSLATED_IMAGE_SHOT_REVISION = 'e2'

export async function translatedImageShotKey(
  target: ShotTarget,
  language: Lang,
  version: string = TRANSLATION_VERSION,
  revision = TRANSLATED_IMAGE_SHOT_REVISION,
) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(version),
  )
  // Keep the original revision, deployment and optional page as separate segments.
  const deploymentId = target.deploymentId.toLowerCase()
  const { origin, pathname } = new URL(shotUrl({ ...target, deploymentId }))
  const rev = `rev-${encodeURIComponent(revision)}`
  const path = `${language}/${target.kind}${pathname}`
  const tag = `${path}/${hexDigest(digest)}/${rev}/`
  return {
    language,
    url: `${origin}/${tag}`,
    tag,
    etag: weakEtag(tag),
    deploymentId,
  }
}

/** Covers and pages are counted apart, and each language of a deployment too. */
export const translatedShotBudgetKey = (target: ShotTarget, language: Lang) =>
  `translated-${target.kind}-shots:${target.deploymentId.toLowerCase()}:${language}`

type Key = Awaited<ReturnType<typeof translatedImageShotKey>>

export async function parseTranslatedCoverUrl(
  url: string,
): Promise<{ target: ShotTarget; key: Key } | null> {
  const [, language, kind, id = '', page] =
    /\/([^/]+)\/(cover|page)\/[^/]+\/([^/]+)\/([^/]+)\//.exec(url) ?? []
  if (!isLang(language)) return null
  const parsed =
    kind === 'page'
      ? parsePageFile(id, `${page}.jpg`)
      : parseCoverFile(`${id}.jpg`)
  if (!parsed) return null
  const target = { ...parsed, deploymentId: parsed.deploymentId.toLowerCase() }
  const key = await translatedImageShotKey(target, language)
  return key.url === url ? { target, key } : null
}

/** Why slides need no translation, for as long as their words are the same. */
export const NEEDLESS = ['same-language', 'other-language'] as const
export type Needless = (typeof NEEDLESS)[number]

const reason = z.enum([...NEEDLESS, 'no-text', 'too-many', 'out-of-range'])
const memo = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('not-needed'), reason }),
  z.strictObject({
    kind: z.literal('unavailable'),
    reason: z.literal('failed'),
  }),
])
type Memo = z.infer<typeof memo>
const lifetime = { 'not-needed': 86400, unavailable: 60 }

export function translatedImageShotMemo(
  value: Memo,
  nowMs: number,
  deploymentId: string,
  language: Lang,
) {
  const seconds = lifetime[value.kind]
  return {
    status: value.kind === 'unavailable' ? 503 : 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${seconds}`,
      'Cache-Tag': shotHeaders(deploymentId)['Cache-Tag'],
    },
    body: JSON.stringify({ value, savedMs: nowMs, language }),
  }
}

export function checkTranslatedImageShotRange(
  target: ShotTarget,
  total: number | null,
) {
  return target.kind === 'page' && total !== null && target.page > total
    ? ({ kind: 'not-needed', reason: 'out-of-range' } as const)
    : null
}

const corp = { 'Cross-Origin-Resource-Policy': 'same-origin' }
const noStore = { ...corp, 'Cache-Control': 'no-store' }
const noCache = { ...corp, 'Cache-Control': 'no-cache' }
const retry = (seconds: number) => ({
  status: 503 as const,
  headers: { ...noStore, 'Retry-After': String(seconds) },
})

function rememberedReader(value: Memo, left: number) {
  if (value.kind === 'unavailable') return retry(left)
  return value.reason === 'out-of-range'
    ? ({ status: 404, headers: noCache } as const)
    : ({ status: 204, headers: noStore } as const)
}

const stored = z.strictObject({
  value: memo,
  savedMs: z.int().nonnegative(),
  language: z.enum(LANGS),
})

/** A hit never refreshes the original lifetime. */
export function readTranslatedImageShotMemo(
  body: string,
  nowMs: number,
  language: Lang,
) {
  if (!Number.isFinite(nowMs)) return null
  try {
    const record = stored.parse(JSON.parse(body))
    if (record.language !== language) return null
    const { value, savedMs } = record
    const age = Math.floor((nowMs - savedMs) / 1000)
    const left = lifetime[value.kind] - age
    if (age < 0 || left <= 0) return null
    return { ...value, reader: rememberedReader(value, left) }
  } catch {
    return null
  }
}

type Shot = Extract<TranslatedShotResult, { kind: 'shot' }>

export function translatedImageShotResult(
  result: TranslatedShotResult,
): Shot | Memo | { kind: 'budget-limit' } {
  switch (result.kind) {
    case 'shot':
      return result
    case 'not-needed':
      return { kind: 'not-needed', reason: result.reason }
    case 'unavailable':
      return result.reason === 'limit'
        ? { kind: 'budget-limit' }
        : { kind: 'unavailable', reason: result.reason }
  }
}

/**
 * What stays true for as long as this version of the slides is there: the picture, or
 * that its words need no translation. Words that could not be read, or were too many
 * for the limits of today, may be another day.
 */
export function lastingResult(
  result: ReturnType<typeof translatedImageShotResult>,
) {
  if (result.kind === 'shot')
    return { kind: 'shot', bytes: result.bytes } as const
  const reason =
    result.kind === 'not-needed'
      ? NEEDLESS.find((lasting) => lasting === result.reason)
      : undefined
  return reason === undefined ? null : ({ kind: 'not-needed', reason } as const)
}

// The caller must supply the confirmed reason before caching a non-image.
type Outcome =
  | { eligibility: 'not-found' | 'denied' }
  | {
      eligibility: 'eligible'
      key: Key
      result: Shot | Memo | { kind: 'rate-limit' | 'budget-limit' }
    }

type Image = {
  status: 200
  headers: ReturnType<typeof shotHeaders>
  body: Shot['bytes']
}

type Decision = {
  reader: { status: 200 | 204 | 404 | 503; headers: Record<string, string> }
  cache: null | ReturnType<typeof translatedImageShotMemo> | Image
}

export function translatedImageHeaders(etag: string): Record<string, string> {
  return {
    ...noCache,
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
  }
}

export function translatedImageShotResponse(
  input: Outcome,
  nowMs: number,
): Decision {
  if (input.eligibility !== 'eligible')
    return { reader: { status: 404, headers: noStore }, cache: null }
  const result = input.result
  const { deploymentId, language } = input.key
  switch (result.kind) {
    case 'shot': {
      const headers = translatedImageHeaders(input.key.etag)
      return {
        reader: { status: 200, headers },
        cache: {
          status: 200,
          headers: shotHeaders(deploymentId),
          body: result.bytes,
        },
      }
    }
    case 'not-needed':
    case 'unavailable':
      return {
        reader: rememberedReader(result, lifetime[result.kind]),
        cache: translatedImageShotMemo(result, nowMs, deploymentId, language),
      }
    case 'rate-limit':
      return { reader: retry(60), cache: null }
    case 'budget-limit':
      return { reader: { status: 503, headers: noStore }, cache: null }
  }
}
