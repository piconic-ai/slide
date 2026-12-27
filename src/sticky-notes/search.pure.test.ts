import { expect, test } from 'vitest'
import { goneSlide, noteOn } from '../activity/test-deeds'
import { noteSays } from './search'

test.each([
  ['@', 'Ask them', '', false],
  ['@', 'Ask @them', '', true],
  ['@', '', 'Guest speaker', false],
  ['@guest', '', 'Guest speaker', false],
  ['guest', '', 'Guest speaker', true],
  ['@han', '', '@hanako', true],
])(
  'F54-AC11: Given slides on another site, When %j is searched for, Then a note that says %j on slides by %j is found: %s',
  (words, note, author, isFound) => {
    const { deckId: _, ...row } = noteOn('talk', '2026-12-27 10:00', {
      ...goneSlide,
      note,
      slide: { ...goneSlide.slide, author },
    }) as ReturnType<typeof noteOn> & { deckId: string }
    const outside = { ...row, externalUrl: 'https://slides.example/talk' }
    expect(noteSays(words)(outside)).toBe(isFound)
  },
)

test('F54-AC11: Given slides kept here, When their speaker is searched for with an "@", Then the note is found', () => {
  expect(noteSays('@speak')(noteOn('talk', '2026-12-27 10:00'))).toBe(true)
  const gone = noteOn('talk', '2026-12-27 10:00', goneSlide)
  expect(noteSays('@gone-')(gone)).toBe(true)
})
