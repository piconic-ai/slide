import { expect, test } from 'vitest'
import { forOneReader } from './kept-lists'

test.each([
  ['private, no-cache', 'private, no-cache'],
  ['private, no-cache, no-transform', 'private, no-cache, no-transform'],
  ['no-cache, no-transform', 'private, no-store, no-transform'],
  ['public, max-age=60', 'private, no-store'],
  ['private, max-age=31536000, immutable', 'private, no-store'],
  ['private, no-store, no-transform', 'private, no-store, no-transform'],
  ['', 'private, no-store'],
  [null, 'private, no-store'],
])(
  'F53-AC12: Given an answer that says %j, When it brings a cookie of its reader, Then it says %j',
  (said, says) => expect(forOneReader(said)).toBe(says),
)
