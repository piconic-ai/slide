import { expect, test } from 'vitest'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import {
  checkTranslatedImageShotRange,
  translatedImageShotKey,
  translatedImageShotMemo,
  translatedImageShotResponse,
  translatedImageShotResult,
  parseTranslatedImageShotPath,
  readTranslatedImageShotMemo,
} from './translated-image-shot'
import {
  parsePageFile,
  parseShotUrl,
  shotHeaders,
  shotTag,
  shotUrl,
} from './shot'

const id = '7ae11c67-633f-4f21-b2b1-80af84107428'
const cover = { kind: 'cover', deploymentId: id } as const
const page = (page: number) =>
  ({ kind: 'page', deploymentId: id, page }) as const
const base = `/covers/en/${id}`

test.each(['ja', 'en'])(
  'Given a %s image path, When parsed, Then the cover and pages 1 and 200 retain the target language',
  (language) => {
    const path = `/covers/${language}/${id}`
    expect(parseTranslatedImageShotPath(`${path}.jpg`)).toEqual({
      language,
      target: cover,
    })
    expect(parsePageFile(language, `${id}.jpg`)).toBeNull()
    expect(parsePageFile(language, '1.jpg')).toBeNull()
    for (const n of [1, 200]) {
      expect(parseTranslatedImageShotPath(`${path}/${n}.jpg`)).toEqual({
        language,
        target: page(n),
      })
    }
    const upper = id.toUpperCase()
    const upperPath = `/covers/${language}/${upper}.jpg`
    expect(parseTranslatedImageShotPath(upperPath)).toEqual({
      language,
      target: { ...cover, deploymentId: upper },
    })
  },
)

test.each([
  ...['EN', 'JA', 'en-US', 'fr', '%65n', '%6Aa', ''].map(
    (lang) => `/covers/${lang}/${id}.jpg`,
  ),
  ...['ja', 'en'].flatMap((lang) =>
    ['0', '01', '201', '1.5', '-1', '+1', '', '%31'].map(
      (n) => `/covers/${lang}/${id}/${n}.jpg`,
    ),
  ),
  `${base.slice(0, -1)}.jpg`,
  `${base}1/1.jpg`,
  `${base}.jpg/`,
  `${base}/1.jpg/`,
  `${base}.png`,
  `/covers/en//${id}.jpg`,
  `${base}.jpg.jpg`,
  `${base}/1/2.jpg`,
  `${base}%2ejpg`,
  `${base}/1.jpeg`,
  `/covers/${id}.jpg`,
  `/covers/${id}/1.jpg`,
])('F50-AC247: Given %s, When parsed, Then no shot is requested', (path) => {
  expect(parseTranslatedImageShotPath(path)).toBeNull()
})

test('F50-AC244 Given covers and pages, When keyed, Then languages, deployments and pages never share prefixes', async () => {
  const other = { ...cover, deploymentId: id.replace('7', '8') }
  const targets = [cover, page(1), page(10), other]
  const keys = await Promise.all(
    targets.map((t) => translatedImageShotKey(t, 'en')),
  )
  expect(keys[0].totalUrl).toBe(keys[1].totalUrl)
  expect(keys[0].totalUrl).not.toBe(keys[3].totalUrl)
  for (const [i, key] of keys.entries()) {
    expect(parseShotUrl(key.url)).toBeNull()
    expect(new URL(key.url).pathname).toBe(`/${key.tag}`)
    expect(key.tag).toMatch(/^en\//)
    expect(matchesIfNoneMatch(key.etag, key.tag.slice(3))).toBe(false)
    expect(key).toEqual(await translatedImageShotKey(targets[i], 'en'))
    expect(keys.filter((k) => key.url.startsWith(k.url))).toEqual([key])
    expect(keys.filter((k) => key.etag.startsWith(k.etag))).toEqual([key])
    for (const target of targets) {
      expect(key.url.startsWith(shotUrl(target))).toBe(false)
      expect(matchesIfNoneMatch(weakEtag(shotTag(target)), key.tag)).toBe(false)
    }
  }
})

test('F50-AC245 Given changed versions or shifted separators, When revalidating, Then old images and validators miss', async () => {
  const current = await translatedImageShotKey(cover, 'en')
  const version = '@cf/openai/gpt-oss-120b#r2'
  expect(current).toEqual(
    await translatedImageShotKey(cover, 'en', version, 'e2'),
  )
  const revised = await translatedImageShotKey(cover, 'en', undefined, 'e10')
  expect(revised.totalUrl).not.toBe(current.totalUrl)
  expect(new URL(revised.totalUrl).pathname).toBe(`/en/total/${id}/rev-e10/`)
  expect(current.tag).toMatch(/\/([a-f0-9]{64})\/rev-e2\/$/)
  expect(matchesIfNoneMatch(current.etag, current.tag)).toBe(true)
  const keys = [
    current,
    await translatedImageShotKey(cover, 'en', '@cf/openai/gpt-oss-120b#r1'),
    revised,
    await translatedImageShotKey(cover, 'en', 'a/b', 'c'),
    await translatedImageShotKey(cover, 'en', 'a', 'b/c'),
    await translatedImageShotKey(cover, 'en', 'a', 'b%2Fc'),
  ]
  for (const key of keys) {
    expect(new URL(key.url).href).toBe(key.url)
    for (const other of keys) {
      if (key === other) continue
      expect(key.url.startsWith(other.url)).toBe(false)
      expect(matchesIfNoneMatch(other.etag, key.tag)).toBe(false)
    }
  }
})

const corp = { 'Cross-Origin-Resource-Policy': 'same-origin' }
const noStore = { ...corp, 'Cache-Control': 'no-store' }
const noCache = { ...corp, 'Cache-Control': 'no-cache' }
const eligibility = 'eligible'

test('F50-AC243 Given a translated JPEG, When served, Then only its bytes are cached for a year', async () => {
  const key = await translatedImageShotKey(page(1), 'en')
  const bytes = new Uint8Array([255, 216, 255])
  const result = translatedImageShotResult({ kind: 'shot', bytes })
  const answer = translatedImageShotResponse({ eligibility, key, result }, 0)
  const headers = {
    ...noCache,
    ETag: key.etag,
    'Content-Type': 'image/jpeg',
    'X-Content-Type-Options': 'nosniff',
  }
  expect(answer.reader).toEqual({ status: 200, headers })
  const cache = { status: 200, headers: shotHeaders(id), body: bytes }
  expect(answer.cache).toEqual(cache)
})

test.each([
  'same-language',
  'other-language',
  'no-text',
  'too-many',
  'out-of-range',
] as const)(
  'F50-AC250 Given %s, When confirmed, Then a private decision survives one day as internal 200 JSON',
  async (reason) => {
    const key = await translatedImageShotKey(page(3), 'en')
    const result =
      reason === 'out-of-range'
        ? ({ kind: 'not-needed', reason } as const)
        : translatedImageShotResult({ kind: 'not-needed', reason, total: 3 })
    const { reader, cache } = translatedImageShotResponse(
      { eligibility, key, result },
      0,
    )
    if (reason === 'out-of-range')
      expect(reader).toEqual({ status: 404, headers: noCache })
    else expect(reader).toEqual({ status: 204, headers: noStore })
    expect(cache?.status).toBe(200)
    expect(cache?.headers['Cache-Control']).toBe('public, max-age=86400')
    expect(cache?.headers['Cache-Tag']).toBe(`deployment-${id}`)
    const body = String(cache?.body)
    expect(readTranslatedImageShotMemo(body, 86399999, 'en')).toEqual({
      kind: 'not-needed',
      reason,
      reader,
    })
    expect(readTranslatedImageShotMemo(body, 86400000, 'en')).toBeNull()
  },
)

test('F50-AC250 Given a cached total, When checking before launch, Then only later pages are excluded', () => {
  const value = { kind: 'total', total: 2 } as const
  const { body, headers } = translatedImageShotMemo(value, 0, id, 'en')
  expect(headers['Cache-Tag']).toBe(`deployment-${id}`)
  expect(readTranslatedImageShotMemo(body, 31535999999, 'en')).toEqual(value)
  expect(readTranslatedImageShotMemo(body, 31536000000, 'en')).toBeNull()
  expect(checkTranslatedImageShotRange(page(3), 2)?.reason).toBe('out-of-range')
  expect(checkTranslatedImageShotRange(page(2), 2)).toBeNull()
  expect(checkTranslatedImageShotRange(page(3), null)).toBeNull()
  expect(checkTranslatedImageShotRange(cover, 2)).toBeNull()
})

test('F50-AC250 Given malformed or future records, When read, Then all are misses', () => {
  const future = translatedImageShotMemo(
    { kind: 'total', total: 2 },
    1,
    id,
    'en',
  ).body
  for (const body of ['', '{', 'null', '{}', future])
    expect(readTranslatedImageShotMemo(body, 0, 'en')).toBeNull()
  for (const value of [
    ...[0, -1, 1.5, '2', 10000].map((total) => ({ kind: 'total', total })),
    { kind: 'not-needed', reason: 'timeout' },
    { kind: 'unavailable', reason: 'limit' },
    { kind: 'unavailable' },
    { kind: 'unavailable', total: 5 },
  ]) {
    const body = JSON.stringify({ language: 'en', value, savedMs: 0 })
    expect(readTranslatedImageShotMemo(body, 0, 'en')).toBeNull()
  }
})

test.each([-1, 0.5, '0'])(
  'F50-AC250 Given invalid savedMs %s, When reading a total, Then the memo is ignored',
  (savedMs) => {
    const value = { kind: 'total', total: 2 }
    const body = JSON.stringify({ language: 'en', value, savedMs })
    expect(readTranslatedImageShotMemo(body, 1, 'en')).toBeNull()
  },
)

test.each([NaN, Infinity, -Infinity])(
  'F50-AC243 Given nowMs %s, When reading a failure, Then the memo is ignored',
  (nowMs) => {
    const value = { kind: 'unavailable', reason: 'failed' } as const
    const { body } = translatedImageShotMemo(value, 0, id, 'en')
    expect(readTranslatedImageShotMemo(body, nowMs, 'en')).toBeNull()
  },
)

test('F50-AC243 Given a missing or denied deployment, When requested, Then no image is stored or served', () => {
  for (const eligibility of ['not-found', 'denied'] as const)
    expect(translatedImageShotResponse({ eligibility }, 0)).toEqual({
      reader: { status: 404, headers: noStore },
      cache: null,
    })
})

test('F50-AC243 F50-AC258 Given a transient failure, When remembered, Then retry counts down for one minute', async () => {
  const key = await translatedImageShotKey(cover, 'en')
  const result = translatedImageShotResult({
    kind: 'unavailable',
    reason: 'failed',
    total: 2,
  })
  const { reader, cache } = translatedImageShotResponse(
    { eligibility, key, result },
    100,
  )
  const headers = { ...noStore, 'Retry-After': '60' }
  expect(reader).toEqual({ status: 503, headers })
  expect(cache?.status).toBe(503)
  expect(cache?.headers['Cache-Control']).toBe('public, max-age=60')
  expect(cache?.headers['Cache-Tag']).toBe(`deployment-${id}`)
  const body = String(cache?.body)
  expect(readTranslatedImageShotMemo(body, 100, 'en')).toEqual({
    kind: 'unavailable',
    reason: 'failed',
    reader,
  })
  expect(readTranslatedImageShotMemo(body, 60099, 'en')).toMatchObject({
    reader: { headers: { 'Retry-After': '1' } },
  })
  expect(readTranslatedImageShotMemo(body, 60100, 'en')).toBeNull()
})

test('F50-AC258 Given a translation limit, When mapped, Then 503 has no retry or memo', async () => {
  const key = await translatedImageShotKey(cover, 'en')
  const result = translatedImageShotResult({
    kind: 'unavailable',
    reason: 'limit',
  })
  expect(translatedImageShotResponse({ eligibility, key, result }, 0)).toEqual({
    reader: { status: 503, headers: noStore },
    cache: null,
  })
})

test('F50-AC258 Given exhausted limits, When refused, Then only rate limits advise retry and neither is cached', async () => {
  const key = await translatedImageShotKey(cover, 'en')
  for (const kind of ['rate-limit', 'budget-limit'] as const) {
    const headers =
      kind === 'rate-limit' ? { ...noStore, 'Retry-After': '60' } : noStore
    const answer = translatedImageShotResponse(
      { eligibility, key, result: { kind } },
      0,
    )
    expect(answer).toEqual({ reader: { status: 503, headers }, cache: null })
  }
})
