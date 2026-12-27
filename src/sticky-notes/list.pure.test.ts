import { expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { copyUrl, notePath, type ListNote } from './list'

const note = (page: number | null): ListNote => ({
  id: 'note',
  deckId: 'deck',
  createdAt: 1,
  page,
  color: 'green',
  marked: false,
  note: 'Memo',
  slide: { kind: 'hidden' },
  look: { kind: 'closed' },
})

test('F54-AC5, F48-AC131: Given the current share address, when opening notes with and without pages, then only numbered notes append a page', () => {
  const handle = handleSchema.parse('writer')
  const slide = {
    kind: 'readable',
    handle,
    author: handle,
    title: 'Title',
    slug: deckSlugSchema.parse('current'),
  } as const
  expect(notePath(slide, null)).toBe('/@writer/current')
  expect(notePath(slide, 7)).toBe('/@writer/current/7')
  expect(copyUrl(note(1), slide)).toBe('/@writer/current')
  expect(copyUrl(note(3), slide)).toBe('/@writer/current/3')
  const externalUrl = 'https://external.test/deck'
  expect(copyUrl({ ...note(3), externalUrl }, slide)).toBe(externalUrl)
})
