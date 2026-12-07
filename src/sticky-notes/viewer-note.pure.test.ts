import { expect, test } from 'vitest'
import { returnToShare } from '../share/path'
import { createStickyNoteSchema } from './note'
import {
  addressPage,
  memoRefused,
  reportedPage,
  stickyBody,
  stickyOutcome,
} from './viewer-note'

test.each([
  [undefined, null],
  ['/@alice', null],
  ['/@alice/talk', 1],
  ['/@alice/talk/9999', 9999],
  ['/@alice/talk/10000', null],
] as const)(
  'F48-AC1/AC13: Given report %s, when starting a note, then its page is %s',
  (path, page) => {
    expect(reportedPage(path)).toBe(page)
  },
)

test('F48-AC2/AC3/AC4: Given repeated notes on one page, when preparing each request, then blank and full-length memos are valid', () => {
  for (const note of ['', '😀'.repeat(1000)]) {
    expect(stickyBody(note, 'navy', 7)).toMatchObject({
      success: true,
      data: { note, color: 'navy', page: 7 },
    })
  }
  expect(stickyBody('😀'.repeat(1001), 'red', null).success).toBe(false)
  expect(stickyBody('', 'blue', null).success).toBe(false)
})

test.each([
  [201, 'saved'],
  [401, 'login'],
  [403, 'forbidden'],
  [500, 'error'],
] as const)(
  'F48-AC1/AC16: Given HTTP %i, when saving, then the outcome is %s',
  (status, outcome) => {
    expect(stickyOutcome(status)).toBe(outcome)
  },
)

test.each(['/@alice/talk', '/@alice/talk/4'])(
  'F48-AC16: Given %s, when returning with the sticky marker, then the exact destination survives',
  (path) => {
    expect(returnToShare(path + '?sticky=new')).toBe(path + '?sticky=new')
  },
)

test.each([
  '//evil.example/@alice/talk?sticky=new',
  'https://evil.example/@alice/talk?sticky=new',
  '/@alice?sticky=new',
  '/@alice/talk?sticky=new&to=x',
  '/@alice/talk?foo=1?sticky=new',
  '/@alice/talk?sticky=old',
  '/@alice/talk?sticky=new#x',
])(
  'F48-AC16: Given %s, when validating the return path, then the destination is rejected',
  (path) => {
    expect(returnToShare(path)).toBe('/my/slides')
  },
)

test.each([
  ['/@alice/talk/3', 3],
  ['/@alice/talk', null],
  ['/@alice', null],
  ['/@alice/talk/0', null],
] as const)(
  'F48-AC16: Given the address %s, when the frame has not reported, then the note names page %s',
  (path, page) => {
    expect(addressPage(path)).toBe(page)
  },
)

test('F48-AC2: Given a memo over the limit or a bad color, when the request is refused, then only the memo case says so', () => {
  expect(memoRefused(stickyBody('😀'.repeat(1001), 'red', 1))).toBe(true)
  expect(memoRefused(stickyBody('ok', 'blue', 1))).toBe(false)
  expect(memoRefused(stickyBody('ok', 'red', 1))).toBe(false)
  expect(stickyOutcome(403)).toBe('forbidden')
})

test.each([
  ['', 'yellow', null],
  ['ok', 'red', 1],
  ['ok', 'navy', 9999],
  ['ok', 'red', 0],
  ['ok', 'red', 10000],
  ['ok', 'red', 1.5],
  ['ok', 'blue', 3],
  ['😀'.repeat(1000), 'green', 2],
  ['😀'.repeat(1001), 'green', 2],
  [42, 'green', 2],
  [null, 'green', 2],
] as const)(
  'F48-AC2: Given note %j, color %s and page %s, When the form and the server both check it, Then they agree',
  (note, color, page) => {
    expect(stickyBody(note, color, page).success).toBe(
      createStickyNoteSchema.safeParse({ note, color, page }).success,
    )
  },
)
