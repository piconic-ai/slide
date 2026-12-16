import { expect, test } from 'vitest'
import { matchesIfNoneMatch, weakEtag } from '../preview/etag'
import {
  checkEnglishShotRange,
  englishShotKey,
  englishShotMemo,
  englishShotResponse,
  englishShotResult,
  parseEnglishShotPath,
  readEnglishShotMemo,
} from './english-shot'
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

test('F50-AC178 Given English paths, When parsed, Then only English targets match and en fails the original UUID check', () => {
  const parsed = parseEnglishShotPath(`${base}.jpg`)
  expect(parsed).toEqual({ language: 'en', target: cover })
  expect(parsePageFile('en', `${id}.jpg`)).toBeNull()
  expect(parsePageFile('en', '1.jpg')).toBeNull()
  for (const n of [1, 200]) {
    expect(parseEnglishShotPath(`${base}/${n}.jpg`)).toEqual({
      language: 'en',
      target: page(n),
    })
  }
  const upper = id.toUpperCase()
  expect(parseEnglishShotPath(`/covers/en/${upper}.jpg`)?.target).toEqual({
    ...cover,
    deploymentId: upper,
  })
})

test.each([
  ...['EN', 'en-US', 'ja', ''].map((lang) => `/covers/${lang}/${id}.jpg`),
  ...['0', '01', '201', '1.5', '-1', '+1', ''].map((n) => `${base}/${n}.jpg`),
  `${base.slice(0, -1)}.jpg`,
  `${base}1/1.jpg`,
  `${base}.jpg/`,
  `${base}/1.jpg/`,
  `${base}.png`,
  `/covers/en//${id}.jpg`,
  `${base}.jpg.jpg`,
  `${base}.jpg?lang=ja`,
  `${base}/1/2.jpg`,
  `${base}%2ejpg`,
  `${base}/%31.jpg`,
  `${base}/1.jpeg`,
  `/covers/${id}.jpg`,
  `/covers/${id}/1.jpg`,
])('F50-AC178 Given %s, When parsed, Then no shot is requested', (path) => {
  expect(parseEnglishShotPath(path)).toBeNull()
})

test('F50-AC172 Given covers and pages, When keyed, Then languages, deployments and pages never share prefixes', async () => {
  const other = { ...cover, deploymentId: id.replace('7', '8') }
  const targets = [cover, page(1), page(10), other]
  const keys = await Promise.all(targets.map((t) => englishShotKey(t)))
  expect(keys[0].totalUrl).toBe(keys[1].totalUrl)
  expect(keys[0].totalUrl).not.toBe(keys[3].totalUrl)
  for (const [i, key] of keys.entries()) {
    expect(parseShotUrl(key.url)).toBeNull()
    expect(new URL(key.url).pathname).toBe(`/${key.tag}`)
    expect(key.tag).toMatch(/^en\//)
    expect(matchesIfNoneMatch(key.etag, key.tag.slice(3))).toBe(false)
    expect(key).toEqual(await englishShotKey(targets[i]))
    expect(keys.filter((k) => key.url.startsWith(k.url))).toEqual([key])
    expect(keys.filter((k) => key.etag.startsWith(k.etag))).toEqual([key])
    for (const target of targets) {
      expect(key.url.startsWith(shotUrl(target))).toBe(false)
      expect(matchesIfNoneMatch(weakEtag(shotTag(target)), key.tag)).toBe(false)
    }
  }
})

test('F50-AC173 Given changed versions or shifted separators, When revalidating, Then old images and validators miss', async () => {
  const current = await englishShotKey(cover)
  const version = '@cf/openai/gpt-oss-120b#r2'
  expect(current).toEqual(await englishShotKey(cover, version, 'e1'))
  const revised = await englishShotKey(cover, undefined, 'e10')
  expect(revised.totalUrl).not.toBe(current.totalUrl)
  expect(new URL(revised.totalUrl).pathname).toBe(`/en/total/${id}/rev-e10/`)
  expect(current.tag).toMatch(/\/([a-f0-9]{64})\/rev-e1\/$/)
  expect(matchesIfNoneMatch(current.etag, current.tag)).toBe(true)
  const keys = [
    current,
    await englishShotKey(cover, '@cf/openai/gpt-oss-120b#r1'),
    revised,
    await englishShotKey(cover, 'a/b', 'c'),
    await englishShotKey(cover, 'a', 'b/c'),
    await englishShotKey(cover, 'a', 'b%2Fc'),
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

test('F50-AC171 Given a translated JPEG, When served, Then only its bytes are cached for a year', async () => {
  const key = await englishShotKey(page(1))
  const bytes = new Uint8Array([255, 216, 255])
  const result = englishShotResult({ kind: 'shot', bytes })
  const answer = englishShotResponse({ eligibility, key, result }, 0)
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
  'F50-AC187 Given %s, When confirmed, Then a private decision survives one day as internal 200 JSON',
  async (reason) => {
    const key = await englishShotKey(page(3))
    const result =
      reason === 'out-of-range'
        ? ({ kind: 'not-needed', reason } as const)
        : englishShotResult({ kind: 'not-needed', reason, total: 3 })
    const { reader, cache } = englishShotResponse(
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
    expect(readEnglishShotMemo(body, 86399999)).toEqual({
      kind: 'not-needed',
      reason,
      reader,
    })
    expect(readEnglishShotMemo(body, 86400000)).toBeNull()
  },
)

test('F50-AC187 Given a cached total, When checking before launch, Then only later pages are excluded', () => {
  const value = { kind: 'total', total: 2 } as const
  const { body, headers } = englishShotMemo(value, 0, id)
  expect(headers['Cache-Tag']).toBe(`deployment-${id}`)
  expect(readEnglishShotMemo(body, 31535999999)).toEqual(value)
  expect(readEnglishShotMemo(body, 31536000000)).toBeNull()
  expect(checkEnglishShotRange(page(3), 2)?.reason).toBe('out-of-range')
  expect(checkEnglishShotRange(page(2), 2)).toBeNull()
  expect(checkEnglishShotRange(page(3), null)).toBeNull()
  expect(checkEnglishShotRange(cover, 2)).toBeNull()
})

test('F50-AC187 Given malformed or future records, When read, Then all are misses', () => {
  const future = englishShotMemo({ kind: 'total', total: 2 }, 1, id).body
  for (const body of ['', '{', 'null', '{}', future])
    expect(readEnglishShotMemo(body, 0)).toBeNull()
  for (const value of [
    ...[0, -1, 1.5, '2', 10000].map((total) => ({ kind: 'total', total })),
    { kind: 'not-needed', reason: 'timeout' },
    { kind: 'unavailable', reason: 'limit' },
    { kind: 'unavailable' },
    { kind: 'unavailable', total: 5 },
  ]) {
    const body = JSON.stringify({ value, savedMs: 0 })
    expect(readEnglishShotMemo(body, 0)).toBeNull()
  }
})

test.each([-1, 0.5, '0'])(
  'F50-AC187 Given invalid savedMs %s, When reading a total, Then the memo is ignored',
  (savedMs) => {
    const body = JSON.stringify({ value: { kind: 'total', total: 2 }, savedMs })
    expect(readEnglishShotMemo(body, 1)).toBeNull()
  },
)

test.each([NaN, Infinity, -Infinity])(
  'F50-AC171 Given nowMs %s, When reading a failure, Then the memo is ignored',
  (nowMs) => {
    const value = { kind: 'unavailable', reason: 'failed' } as const
    const { body } = englishShotMemo(value, 0, id)
    expect(readEnglishShotMemo(body, nowMs)).toBeNull()
  },
)

test('F50-AC171 Given a missing or denied deployment, When requested, Then no image is stored or served', () => {
  for (const eligibility of ['not-found', 'denied'] as const)
    expect(englishShotResponse({ eligibility }, 0)).toEqual({
      reader: { status: 404, headers: noStore },
      cache: null,
    })
})

test('F50-AC171 F50-AC188 Given a transient failure, When remembered, Then retry counts down for one minute', async () => {
  const key = await englishShotKey(cover)
  const result = englishShotResult({
    kind: 'unavailable',
    reason: 'failed',
    total: 2,
  })
  const { reader, cache } = englishShotResponse(
    { eligibility, key, result },
    100,
  )
  const headers = { ...noStore, 'Retry-After': '60' }
  expect(reader).toEqual({ status: 503, headers })
  expect(cache?.status).toBe(503)
  expect(cache?.headers['Cache-Control']).toBe('public, max-age=60')
  expect(cache?.headers['Cache-Tag']).toBe(`deployment-${id}`)
  const body = String(cache?.body)
  expect(readEnglishShotMemo(body, 100)).toEqual({
    kind: 'unavailable',
    reason: 'failed',
    reader,
  })
  expect(readEnglishShotMemo(body, 60099)).toMatchObject({
    reader: { headers: { 'Retry-After': '1' } },
  })
  expect(readEnglishShotMemo(body, 60100)).toBeNull()
})

test('F50-AC188 Given a translation limit, When mapped, Then 503 has no retry or memo', async () => {
  const key = await englishShotKey(cover)
  const result = englishShotResult({ kind: 'unavailable', reason: 'limit' })
  expect(englishShotResponse({ eligibility, key, result }, 0)).toEqual({
    reader: { status: 503, headers: noStore },
    cache: null,
  })
})

test('F50-AC188 Given exhausted limits, When refused, Then only rate limits advise retry and neither is cached', async () => {
  const key = await englishShotKey(cover)
  for (const kind of ['rate-limit', 'budget-limit'] as const) {
    const headers =
      kind === 'rate-limit' ? { ...noStore, 'Retry-After': '60' } : noStore
    const answer = englishShotResponse(
      { eligibility, key, result: { kind } },
      0,
    )
    expect(answer).toEqual({ reader: { status: 503, headers }, cache: null })
  }
})
