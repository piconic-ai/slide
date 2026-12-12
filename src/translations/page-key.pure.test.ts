import { expect, test } from 'vitest'
import { pageHashOf, pageKeyOf } from './page-key'

const input = {
  sentences: ['こんにちは', 'Hello'],
  target: 'en',
  version: 'v1',
} as const

test('F50-AC11: Given the same sentences, target and version, When keyed twice, Then the keys are equal', async () => {
  const first = await pageKeyOf(input)
  const second = await pageKeyOf({ ...input, sentences: [...input.sentences] })
  expect(second).toEqual(first)
})

test('F50-AC12: Given one sentence changed, When keyed, Then the page hash differs', async () => {
  const first = await pageKeyOf(input)
  const changed = await pageKeyOf({ ...input, sentences: ['こんにちは', 'Hi'] })
  expect(changed.pageHash).not.toBe(first.pageHash)
})

test('F50-AC12: Given the same sentences in another order, When keyed, Then the page hash differs', async () => {
  const first = await pageKeyOf(input)
  const reordered = await pageKeyOf({
    ...input,
    sentences: ['Hello', 'こんにちは'],
  })
  expect(reordered.pageHash).not.toBe(first.pageHash)
})

test('F50-AC12: Given ["ab","c"] and ["a","bc"], When hashed, Then the hashes differ', async () => {
  expect(await pageHashOf(['ab', 'c'])).not.toBe(await pageHashOf(['a', 'bc']))
})

test('F50-AC13: Given another version, When keyed, Then the keys differ and the page hash is the same', async () => {
  const first = await pageKeyOf(input)
  const updated = await pageKeyOf({ ...input, version: 'v2' })
  expect(first.version).toBe('v1')
  expect(updated).toEqual({ ...first, version: 'v2' })
})

test('Given the target en, When keyed, Then the source is ja, and the other way round', async () => {
  expect(await pageKeyOf(input)).toMatchObject({
    sourceLang: 'ja',
    targetLang: 'en',
  })
  expect(await pageKeyOf({ ...input, target: 'ja' })).toMatchObject({
    sourceLang: 'en',
    targetLang: 'ja',
  })
})

test('Given known sentences, When hashed, Then the hash is the SHA-256 of their JSON', async () => {
  expect(await pageHashOf(input.sentences)).toBe(
    '4c8cda6705a1ce9139d236424ab8a7618591863e6f75512e556f2501d3b72fa5',
  )
})
