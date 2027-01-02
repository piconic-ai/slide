import { expect, test } from 'vitest'
import {
  translatedImageShotKey,
  parseTranslatedCoverUrl,
  translatedShotBudgetKey,
} from './translated-image-shot'
import { pageShotBudgetKey, type ShotTarget } from './shot'

const id = '7ae11c67-633f-4f21-b2b1-80af84107428'
const target = { kind: 'cover', deploymentId: id } as const
const page = { kind: 'page', deploymentId: id, page: 3 } as const

test('F50-AC246: Given a deployment, When keys are compared, Then those of its cover, of all its pages and of the originals differ', () => {
  const keyOf = (part: ShotTarget, deploymentId = id) =>
    translatedShotBudgetKey({ ...part, deploymentId }, 'en')
  expect(keyOf(target)).toBe(`translated-cover-shots:${id}:en`)
  expect(keyOf(page)).toBe(`translated-page-shots:${id}:en`)
  expect(keyOf({ ...page, page: 4 })).toBe(keyOf(page))
  for (const part of [target, page]) {
    expect(keyOf(part)).not.toBe(pageShotBudgetKey(id))
    expect(keyOf(part, id.toUpperCase())).toBe(keyOf(part))
    expect(keyOf(part, id.replace('7', '8'))).not.toBe(keyOf(part))
  }
})

test.each([target, page])(
  'F50-AC245: Given an internal URL of %j, When its revision or shape is invalid, Then it is rejected',
  async (target) => {
    const key = await translatedImageShotKey(target, 'en')
    const { url } = key
    expect(await parseTranslatedCoverUrl(url)).toEqual({ target, key })
    for (const invalid of [
      (await translatedImageShotKey(target, 'en', 'old-version')).url,
      (await translatedImageShotKey(target, 'en', undefined, 'e0')).url,
      url.replace('cover-shots.internal', 'other.internal'),
      url.replace('https:', 'http:'),
      `${url}?x=1`,
      `${url}#fragment`,
      url.replace(id, `${id}/1`),
      url.replace(id, `${id}/201`),
      url.replace(/\/(cover|page)\//, (kind) =>
        kind === '/cover/' ? '/page/' : '/cover/',
      ),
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
  },
)
