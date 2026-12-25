import { expect, test } from 'vitest'
import { reasonLabel } from './failure-reason'

test('explains known reasons and keeps unknown ones visible', () => {
  expect(reasonLabel('daily_starts_exceeded', 'ja')).toMatch(/24時間/)
  expect(reasonLabel('something_new', 'ja')).toBe('something_new')
})
