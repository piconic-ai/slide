import { expect, test } from 'vitest'
import {
  translatedCoverShotBudgetKey,
  translatedImageShotKey,
  parseTranslatedCoverUrl,
} from './translated-image-shot'
import { pageShotBudgetKey } from './shot'

const id = '7ae11c67-633f-4f21-b2b1-80af84107428'
const target = { kind: 'cover', deploymentId: id } as const

test('F50-AC246: Given a deployment, When keys are compared, Then English and original budgets differ', () => {
  const key = translatedCoverShotBudgetKey(id, 'en')
  expect(key).toBe(`translated-cover-shots:${id}:en`)
  expect(key).not.toBe(pageShotBudgetKey(id))
  expect(translatedCoverShotBudgetKey(id.toUpperCase(), 'en')).toBe(key)
  expect(translatedCoverShotBudgetKey(id.replace('7', '8'), 'en')).not.toBe(key)
})

test('F50-AC245: Given an internal URL, When its revision or shape is invalid, Then it is rejected', async () => {
  const key = await translatedImageShotKey(target, 'en')
  const { url } = key
  expect(await parseTranslatedCoverUrl(url)).toEqual({ target, key })
  for (const invalid of [
    (await translatedImageShotKey(target, 'en', 'old-version')).url,
    (await translatedImageShotKey(target, 'en', undefined, 'e0')).url,
    (await translatedImageShotKey({ ...target, kind: 'page', page: 1 }, 'en'))
      .url,
    url.replace('cover-shots.internal', 'other.internal'),
    url.replace('https:', 'http:'),
    `${url}?x=1`,
    `${url}#fragment`,
    url.replace(id, `${id}/1`),
    url.slice(0, -1),
    url.replace(id, 'not-a-uuid'),
    url.replace(id, id.toUpperCase()),
    '',
    'not a url',
    'https://cover-shots.internal/',
    url.replace(id, 'a'.repeat(100_000)),
  ]) {
    expect(await parseTranslatedCoverUrl(invalid), invalid).toBeNull()
  }
})
