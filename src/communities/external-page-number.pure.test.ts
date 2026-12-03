import { expect, test } from 'vitest'
import { externalPageNumber, externalPageUrl } from './external-page-number'

test.each([
  ['?slide=3#4', { kind: 'query', page: 3 }],
  ['?slide=0#4', null],
  ['?slide=03', null],
  ['#9999', { kind: 'hash', page: 9999 }],
  ['#10000', null],
  ['#/', { kind: 'reveal', page: 1 }],
  ['#/9998', { kind: 'reveal', page: 9999 }],
  ['#/9999', null],
  ['#/3/1', null],
  ['#part', null],
] as const)(
  'F46-AC31: Given %s, When opening the external viewer, Then only supported page numbers get controls',
  (suffix, expected) => {
    expect(externalPageNumber('https://example.org/talk' + suffix)).toEqual(
      expected,
    )
  },
)

test('F46-AC31: Given a bare address, When requesting the second page, Then only a known reveal deck gets a zero-based hash', () => {
  const source = 'https://example.org/talk?theme=dark'
  expect(externalPageNumber(source)).toEqual({ kind: 'hash', page: 1 })
  expect(externalPageNumber(source, 'reveal')).toEqual({
    kind: 'reveal',
    page: 1,
  })
  expect(externalPageUrl(source, 'hash', 2)).toBe(source + '#2')
  expect(externalPageUrl(source, 'reveal', 2)).toBe(source + '#/1')
  expect(externalPageUrl(source + '&slide=1#section', 'query', 2)).toBe(
    source + '&slide=2#section',
  )
})
