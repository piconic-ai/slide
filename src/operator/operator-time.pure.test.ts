import { expect, test } from 'vitest'
import { isoOf } from './operator-time'

test('Given a moment in seconds, When it is shown, Then it is ISO 8601 in UTC, as a time element', () => {
  expect(isoOf(0)).toBe('1970-01-01T00:00:00.000Z')
})
