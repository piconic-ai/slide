import { expect, it } from 'vitest'
import { parseStreamFlag, streamEnabledFor } from './stream-flag'

it.each([
  undefined,
  null,
  1,
  {},
  '',
  '  ',
  ',,',
  'alice',
  '/talk',
  'alice/',
  'a/b/c',
  '@alice/talk',
  'on,',
])('Given %j, When parsing the flag, Then streaming is off', (value) => {
  expect(parseStreamFlag(value)).toEqual({ kind: 'off' })
})

it.each(['on', ' ON '])(
  'Given %j, When parsing the flag, Then all decks are enabled',
  (value) => {
    expect(parseStreamFlag(value)).toEqual({ kind: 'all' })
  },
)

it.each([
  ['alice/talk', ['alice/talk']],
  [' Alice/Talk , bob/deck ', ['alice/talk', 'bob/deck']],
  ['alice/talk,ALICE/Talk', ['alice/talk']],
  ['alice/talk,,', ['alice/talk']],
  ['@bob/deck,alice/talk,a/b/c', ['alice/talk']],
  ['on,alice/talk', ['alice/talk']],
])(
  'Given %j, When parsing the flag, Then only valid distinct deck keys remain',
  (value, keys) => {
    expect(parseStreamFlag(value)).toEqual({
      kind: 'decks',
      decks: new Set(keys),
    })
  },
)

it.each([
  ['', 'alice', 'talk', false],
  ['on', 'bob', 'deck', true],
  ['alice/talk', 'ALICE', 'Talk', true],
  ['alice/talk', 'alice', 'deck', false],
  ['alice/talk', 'bob', 'talk', false],
])(
  'Given %j, When checking %s/%s, Then streaming is enabled: %s',
  (value, handle, slug, enabled) => {
    expect(streamEnabledFor(parseStreamFlag(value), handle, slug)).toBe(enabled)
  },
)
