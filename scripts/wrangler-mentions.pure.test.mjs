import { expect, it } from 'vitest'
import { mentionsWrangler, unexpectedMentions } from './wrangler-mentions.mjs'

it.each([
  ['Wrangler', true],
  ['WRANGLER_CI_MATCH_TAG', true],
  ['wranglerConfig', true],
  ['wrangle', false],
  ['', false],
])(
  'Given %j, When checked for a mention, Then the result is %s',
  (text, expected) => {
    expect(mentionsWrangler(text)).toBe(expected)
  },
)

it('Given empty lists, When compared, Then there are no differences', () => {
  expect(unexpectedMentions([], [])).toEqual({ added: [], stale: [] })
})

it('Given shared, repeated and unsorted paths, When compared, Then only distinct differences are returned in order', () => {
  expect(
    unexpectedMentions(['z', 'both', 'a', 'z'], ['y', 'both', 'b']),
  ).toEqual({
    added: ['a', 'z'],
    stale: ['b', 'y'],
  })
})
