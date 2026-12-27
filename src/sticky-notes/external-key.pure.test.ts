import { expect, test } from 'vitest'
import { externalNoteKey } from './external-key'
import { externalAvailability } from './availability'
import { groupKey } from './list'
import { landingOf } from '../auth/landing'
import { externalStickyReturn } from '../share/external-return'
import { returnToShare, stickyReturnPath } from '../share/path'

test('F48-AC14 Given variant source URLs, when taking a snapshot, then F27-equivalent URLs identify one document', () => {
  for (const url of [
    'https://x/a',
    'http://www.X/a/',
    'https://X/a?utm_source=test#fragment',
  ])
    expect(externalNoteKey(url, ' Title ', ' Speaker ')).toEqual({
      url: 'https://x/a',
      title: 'Title',
      author: 'Speaker',
    })
  expect(externalNoteKey('https://x/b', '', '').url).toBe('https://x/b')
  expect(externalNoteKey('https://x/a', ' ', '').title).toBe('x')
  expect(externalNoteKey('https://x/a', '🌱'.repeat(201), '').title).toBe(
    '🌱'.repeat(200),
  )
})

test('F48-AC28 Given a snapshot, when availability changes, then only readable notes link and hidden ones omit identifying fields', () => {
  const snapshot = { title: 'Old', author: 'Presenter' }
  const current = {
    kind: 'readable',
    title: 'New',
    author: '@writer',
    path: '/@writer/example.org/a',
  } as const
  expect(externalAvailability(snapshot, current)).toEqual(current)
  expect(externalAvailability(snapshot, { kind: 'gone' })).toEqual({
    kind: 'gone',
    ...snapshot,
  })
  expect(externalAvailability(snapshot, { kind: 'hidden' })).toEqual({
    kind: 'hidden',
  })
})

test('F54-AC5: Given a slide on another site and one kept here whose ID is that address, When notes on both are gathered, Then they are two slides', () => {
  const url = 'https://example.org/a'
  const note = {
    id: 'note',
    page: null,
    note: '',
    color: 'green',
    marked: false,
    createdAt: 1,
    slide: { kind: 'hidden' },
    look: { kind: 'closed' },
  } as const
  const outside = groupKey({ ...note, externalUrl: url })
  expect(groupKey({ ...note, id: 'other', externalUrl: url })).toBe(outside)
  expect(groupKey({ ...note, deckId: url })).not.toBe(outside)
})

test('F48-AC14 Given external sign-in destinations, when returning, then the original source query survives intact', () => {
  for (const path of [
    '/view/example.org/a',
    '/@writer/example.org/a%2Fb?x=%23&sticky=new',
  ]) {
    const marked = stickyReturnPath(path)
    expect(externalStickyReturn(marked)).toBe(path)
    expect(landingOf(marked)).toBe(path + '#sticky=new')
  }
  for (const path of [
    '/view//evil.org',
    '/view/example.org/../../settings',
    '//evil.org/view/example.org',
    '/view/example.org/a#x',
    '/view/evil.org\\x',
  ]) {
    expect(externalStickyReturn(stickyReturnPath(path))).toBeNull()
    expect(landingOf(stickyReturnPath(path))).toBe('/my/slides')
    expect(returnToShare(stickyReturnPath(path))).toBe('/my/slides')
  }
})
