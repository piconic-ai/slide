import { expect, test } from 'vitest'
import { goneSlide, noteOn } from '../activity/test-deeds'
import { noteSays } from './search'

test('F54-AC11: Given slides whose speaker nobody named, When "@" is searched for, Then only a note that has one is found', () => {
  const unnamed = {
    ...goneSlide,
    slide: { ...goneSlide.slide, author: '' },
  }
  const found = (note: string) =>
    noteSays('@')(noteOn('talk', '2026-12-27 10:00', { note, ...unnamed }))
  expect(found('Ask them')).toBe(false)
  expect(found('Ask @them')).toBe(true)
  expect(noteSays('@')(noteOn('talk', '2026-12-27 10:00'))).toBe(true)
})
