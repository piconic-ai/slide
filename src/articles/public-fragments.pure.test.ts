import { expect, test } from 'vitest'
import {
  keepPublicFragment,
  publicFragmentKey,
  readPublicFragment,
} from './public-fragments'

test('Given a public fragment, When the source text changes under the same revision, Then it is rendered again', () => {
  const key = publicFragmentKey('https://example.test', 'recreated', 1, 'ja')
  keepPublicFragment(key, 'first body', '<p>first body</p>')
  expect(readPublicFragment(key, 'first body')).toBe('<p>first body</p>')
  expect(readPublicFragment(key, 'new body')).toBeUndefined()
})

test('Given more public fragments than fit, When a reader returns, Then an evicted or oversized entry misses', () => {
  const key = (id: number) =>
    publicFragmentKey('https://example.test', String(id), 1, 'en')
  for (let id = 0; id <= 32; id++)
    keepPublicFragment(key(id), 'body', '<p>body</p>')
  expect(readPublicFragment(key(0), 'body')).toBeUndefined()
  expect(readPublicFragment(key(32), 'body')).toBe('<p>body</p>')
  keepPublicFragment(key(33), 'body', 'a'.repeat(64 * 1024))
  expect(readPublicFragment(key(33), 'body')).toBeUndefined()
})
