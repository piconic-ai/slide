import { z } from 'zod'
import { weakEtag } from '../preview/etag'
import { MAX_PAGE } from '../share/path'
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
  const prefix = '/covers/en/'
  if (!path.startsWith(prefix)) return null
  const [first, file, ...rest] = path.slice(prefix.length).split('/')
  if (rest.length) return null
  const target =
    file === undefined ? parseCoverFile(first) : parsePageFile(first, file)
  return target && { target, language: 'en' as const }
}

const TRANSLATED_IMAGE_SHOT_REVISION = 'e1'

export async function translatedImageShotKey(
  target: ShotTarget,
  version: string = TRANSLATION_VERSION,
  revision = TRANSLATED_IMAGE_SHOT_REVISION,
) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(version),
  )
  // Keep the original revision, deployment and optional page as separate segments.
  const { origin, pathname } = new URL(shotUrl(target))
  const rev = `rev-${encodeURIComponent(revision)}`
  const tag = `en/${target.kind}${pathname}/${hexDigest(digest)}/${rev}/`
  return {
    url: `${origin}/${tag}`,
    totalUrl: `${origin}/en/total/${target.deploymentId}/${rev}/`,
    tag,
    etag: weakEtag(tag),
    deploymentId: target.deploymentId,
  }
}

export function translatedCoverShotBudgetKey(deploymentId: string): string {
  return `english-cover-shots:${deploymentId.toLowerCase()}`
}

type Cover = Extract<ShotTarget, { kind: 'cover' }>
type Key = Awaited<ReturnType<typeof translatedImageShotKey>>

export async function parseTranslatedCoverUrl(
  url: string,
): Promise<{ target: Cover; key: Key } | null> {
  const id = /\/en\/cover\/[^/]+\/([^/]+)\//.exec(url)?.[1]
  if (!id) return null
  const parsed = parseCoverFile(`${id}.jpg`)
  if (parsed?.kind !== 'cover') return null
  const target = { ...parsed, deploymentId: parsed.deploymentId.toLowerCase() }
  const key = await translatedImageShotKey(target)
  return key.url === url ? { target, key } : null
}

const reason = z.enum([
  'same-language',
  'other-language',
  'no-text',
  'too-many',
  'out-of-range',
])
const memo = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('not-needed'), reason }),
  z.strictObject({
    kind: z.literal('unavailable'),
    reason: z.literal('failed'),
  }),
  z.strictObject({
    kind: z.literal('total'),
    total: z.int().min(1).max(MAX_PAGE),
  }),
])
type Memo = z.infer<typeof memo>
const lifetime = { 'not-needed': 86400, unavailable: 60, total: 31536000 }

export function translatedImageShotMemo(
  value: Memo,
  nowMs: number,
  deploymentId: string,
) {
  const seconds = lifetime[value.kind]
  return {
    status: value.kind === 'unavailable' ? 503 : 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${seconds}`,
      'Cache-Tag': shotHeaders(deploymentId)['Cache-Tag'],
    },
    body: JSON.stringify({ value, savedMs: nowMs }),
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

type Remembered = Exclude<Memo, { kind: 'total' }>

function rememberedReader(value: Remembered, left: number) {
  if (value.kind === 'unavailable') return retry(left)
  return value.reason === 'out-of-range'
    ? ({ status: 404, headers: noCache } as const)
    : ({ status: 204, headers: noStore } as const)
}

const stored = z.strictObject({ value: memo, savedMs: z.int().nonnegative() })

/** A hit never refreshes the original lifetime. */
export function readTranslatedImageShotMemo(body: string, nowMs: number) {
  if (!Number.isFinite(nowMs)) return null
  try {
    const { value, savedMs } = stored.parse(JSON.parse(body))
    const age = Math.floor((nowMs - savedMs) / 1000)
    const left = lifetime[value.kind] - age
    if (age < 0 || left <= 0) return null
    return value.kind === 'total'
      ? value
      : { ...value, reader: rememberedReader(value, left) }
  } catch {
    return null
  }
}

type Shot = Extract<TranslatedShotResult, { kind: 'shot' }>

// The page total is stored separately from the decision for this image.
export function translatedImageShotResult(
  result: TranslatedShotResult,
): Shot | Remembered | { kind: 'budget-limit' } {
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

// The caller must supply the confirmed reason before caching a non-image.
type Outcome =
  | { eligibility: 'not-found' | 'denied' }
  | {
      eligibility: 'eligible'
      key: Key
      result: Shot | Remembered | { kind: 'rate-limit' | 'budget-limit' }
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
  switch (result.kind) {
    case 'shot': {
      const headers = translatedImageHeaders(input.key.etag)
      return {
        reader: { status: 200, headers },
        cache: {
          status: 200,
          headers: shotHeaders(input.key.deploymentId),
          body: result.bytes,
        },
      }
    }
    case 'not-needed':
    case 'unavailable':
      return {
        reader: rememberedReader(result, lifetime[result.kind]),
        cache: translatedImageShotMemo(result, nowMs, input.key.deploymentId),
      }
    case 'rate-limit':
      return { reader: retry(60), cache: null }
    case 'budget-limit':
      return { reader: { status: 503, headers: noStore }, cache: null }
  }
}
