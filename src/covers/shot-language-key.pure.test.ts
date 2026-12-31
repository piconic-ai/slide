import { expect, test } from 'vitest'
import {
  parseTranslatedCoverUrl,
  readTranslatedImageShotMemo,
  translatedImageShotKey,
  translatedImageShotMemo,
  translatedShotBudgetKey,
} from './translated-image-shot'

const id = '7ae11c67-633f-4f21-b2b1-80af84107428'
const cover = { kind: 'cover', deploymentId: id } as const

test('F50-AC244 F50-AC245: Given two languages, When keying covers and first pages, Then images and validators differ and totals follow the language', async () => {
  const page = { kind: 'page', deploymentId: id, page: 1 } as const
  const keys = []
  for (const language of ['ja', 'en'] as const) {
    const key = await translatedImageShotKey(cover, language)
    const first = await translatedImageShotKey(page, language)
    const old = await translatedImageShotKey(cover, language, undefined, 'e1')
    const prior = await translatedImageShotKey(cover, language, 'old')
    keys.push(key, first, old, prior)
    expect(key.language).toBe(language)
    expect(new URL(key.url).pathname).toBe('/' + key.tag)
    expect(key.tag.startsWith(language + '/cover/')).toBe(true)
    expect(first.totalUrl).toBe(key.totalUrl)
    const total = `/${language}/total/${id}/rev-e2/`
    expect(new URL(key.totalUrl).pathname).toBe(total)
    const parsed = await parseTranslatedCoverUrl(key.url)
    expect(parsed).toEqual({ target: cover, key })
    expect(await parseTranslatedCoverUrl(old.url)).toBeNull()
  }
  for (const field of ['url', 'tag', 'etag'] as const)
    expect(new Set(keys.map((key) => key[field])).size).toBe(keys.length)
})

test('Given a Japanese internal URL, When its language or spelling is invalid, Then parsing fails', async () => {
  const { url } = await translatedImageShotKey(cover, 'ja')
  for (const segment of ['fr', 'JA', '%6Aa', 'ja/extra', ''])
    expect(await parseTranslatedCoverUrl(url.replace('ja', segment))).toBeNull()
  const upper = url.replace(id, id.toUpperCase())
  expect(await parseTranslatedCoverUrl(upper)).toBeNull()
})

test('F50-AC246: Given mixed case IDs, When requesting both languages, Then each has one distinct allowance key', () => {
  for (const language of ['ja', 'en'] as const) {
    const key = translatedShotBudgetKey(cover, language)
    expect(key).toBe(`translated-cover-shots:${id}:${language}`)
    const upper = { ...cover, deploymentId: id.toUpperCase() }
    expect(translatedShotBudgetKey(upper, language)).toBe(key)
  }
})

test.each([
  { kind: 'not-needed', reason: 'other-language' },
  { kind: 'total', total: 1 },
] as const)(
  'F50-AC250: Given a stored %j, When its language is missing or different, Then it cannot suppress a capture',
  (value) => {
    const { body } = translatedImageShotMemo(value, 0, id, 'ja')
    expect(readTranslatedImageShotMemo(body, 0, 'ja')).toMatchObject(value)
    expect(readTranslatedImageShotMemo(body, 0, 'en')).toBeNull()
    const legacy = JSON.stringify({ value, savedMs: 0 })
    expect(readTranslatedImageShotMemo(legacy, 0, 'ja')).toBeNull()
  },
)
