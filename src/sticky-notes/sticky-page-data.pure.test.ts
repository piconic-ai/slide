import { expect, it } from 'vitest'
import { MAX_PAGE } from '../share/path'
import {
  notePages,
  formatStickyPages,
  parseStickyPages,
  hasNoteOn,
} from './sticky-page-data'

it('sorts pages once and omits notes without a page', () => {
  const notes = [MAX_PAGE, 3, null, 1, 3].map((page) => ({
    page,
    id: 'a',
    color: 'red' as const,
    note: '',
    marked: false,
    createdAt: 0,
  }))
  const pages = notePages(notes)
  expect(pages).toEqual([1, 3, MAX_PAGE])
  expect(formatStickyPages(pages)).toBe('1,3,' + MAX_PAGE)
  expect(parseStickyPages(formatStickyPages(pages))).toEqual(pages)
  expect(hasNoteOn(pages, 3)).toBe(true)
  expect(hasNoteOn(pages, null)).toBe(false)
  expect(hasNoteOn(pages, 2)).toBe(false)
  expect(formatStickyPages(notePages([]))).toBeUndefined()
})
it.each([
  undefined,
  '',
  '3,,4',
  '4,3',
  '0',
  '1e2',
  ' 3',
  '3,3',
  '999999999999999999999',
  '３',
  '03',
  '3\n',
  '3,',
  String(MAX_PAGE + 1),
])('rejects the entire dataset value %j', (value) => {
  expect(parseStickyPages(value)).toEqual([])
})
