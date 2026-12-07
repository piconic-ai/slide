import { expect, test } from 'vitest'
import { returnToShare } from '../share/path'
import { reportedPage, stickyBody, stickyOutcome } from './viewer-note'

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
  [403, 'error'],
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
