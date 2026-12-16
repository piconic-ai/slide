import { expect, test } from 'vitest'
import { eventOf } from './translate-pages'

const translated = {
  page: 5,
  kind: 'translated',
  source: 'ja',
  texts: ['First'],
} as const
const failed = { page: 5, kind: 'failed', reason: 'failed' } as const
const skipped = { page: 5, kind: 'skipped' } as const

test('F50-AC197: Given translated and skipped outcomes, When creating events, Then each retains only its known source and available texts', () => {
  expect(eventOf(translated)).toStrictEqual({
    event: 'page',
    page: 5,
    status: 'translated',
    source: 'ja',
    texts: ['First'],
  })
  const event = { event: 'page', page: 5, status: 'skipped' }
  expect(eventOf(skipped)).toStrictEqual(event)
  expect(eventOf({ ...skipped, source: 'other' })).toStrictEqual({
    ...event,
    source: 'other',
  })
})

test.each(['limit', 'failed'] as const)(
  'F50-AC197: Given a %s failure, When creating an event, Then its reason stays private',
  (reason) => {
    expect(eventOf({ ...failed, reason })).toStrictEqual({
      event: 'page',
      page: 5,
      status: 'failed',
    })
  },
)
