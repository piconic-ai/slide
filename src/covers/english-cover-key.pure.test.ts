import { expect, test } from 'vitest'
import {
  englishCoverShotBudgetKey,
  englishShotKey,
  parseEnglishCoverUrl,
} from './english-shot'
import { pageShotBudgetKey } from './shot'

const id = '7ae11c67-633f-4f21-b2b1-80af84107428'
const target = { kind: 'cover', deploymentId: id } as const

test('F50-AC174: Given a deployment, When keys are compared, Then English and original budgets differ', () => {
  const key = englishCoverShotBudgetKey(id)
  expect(key).toBe(`english-cover-shots:${id}`)
  expect(key).not.toBe(pageShotBudgetKey(id))
  expect(englishCoverShotBudgetKey(id.toUpperCase())).toBe(key)
  expect(englishCoverShotBudgetKey(id.replace('7', '8'))).not.toBe(key)
})

test('F50-AC173: Given an internal URL, When its revision or shape is invalid, Then it is rejected', async () => {
  const key = await englishShotKey(target)
  const { url } = key
  expect(await parseEnglishCoverUrl(url)).toEqual({ target, key })
  for (const invalid of [
    (await englishShotKey(target, 'old-version')).url,
    (await englishShotKey(target, undefined, 'e0')).url,
    (await englishShotKey({ kind: 'page', deploymentId: id, page: 1 })).url,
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
    expect(await parseEnglishCoverUrl(invalid), invalid).toBeNull()
  }
})
