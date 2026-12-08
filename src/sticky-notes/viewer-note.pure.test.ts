import { expect, test } from 'vitest'
import { returnToShare } from '../share/path'
import { createStickyNoteSchema } from './note'
import {
  addressPage,
  centerOver,
  cornerOf,
  createMemoBody,
  pageOfTotal,
  reportedPage,
} from './viewer-note'
import { checkNewNote } from './note-rules'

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
    expect(checkNewNote(note, 'navy', 7)).toMatchObject({
      success: true,
      data: { note, color: 'navy', page: 7 },
    })
  }
  expect(checkNewNote('😀'.repeat(1001), 'red', null).success).toBe(false)
  expect(checkNewNote('', 'blue', null).success).toBe(false)
})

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
    expect(checkNewNote(note, color, page).success).toBe(
      createStickyNoteSchema.safeParse({ note, color, page }).success,
    )
  },
)

test('Given one character, when creating a deck or external memo, then only its target is sent', () => {
  const memo = { note: 'a', color: 'green' } as const
  expect(createMemoBody({ ...memo, page: 2 })).toEqual({ ...memo, page: 2 })
  expect(createMemoBody({ ...memo, page: null }, 'external')).toEqual({
    ...memo,
    key: 'external',
  })
})

const note = { width: 420, height: 296 }
test.each([
  [
    { left: 100, top: 80, width: 960, height: 540 },
    { left: 370, top: 202 },
  ],
  // A slide scrolled partly out of view still keeps the card on screen.
  [
    { left: 100, top: -500, width: 960, height: 540 },
    { left: 370, top: 16 },
  ],
  [
    { left: 100, top: 700, width: 960, height: 540 },
    { left: 370, top: 488 },
  ],
  // A window narrower than the card pins it to the margin.
  [
    { left: 0, top: 0, width: 300, height: 200 },
    { left: 16, top: 16 },
  ],
])(
  'F48-AC43: Given the slide at %j, when the card opens, then it sits at %j over the slide and inside the window',
  (stage, at) => {
    const view =
      stage.width === 300
        ? { width: 320, height: 200 }
        : { width: 1280, height: 800 }
    expect(centerOver(stage, note, view)).toEqual(at)
  },
)

test.each([
  [3, '10', '3/10'],
  [3, undefined, '3'],
  [3, 'ten', '3'],
  [3, '1e2', '3'],
  [3, '0', '3'],
  [3, '2', '3'],
  [null, '10', ''],
] as const)(
  'F48-AC43: Given page %s and total %s, the label is %s',
  (page, total, label) => {
    expect(pageOfTotal(page, total)).toBe(label)
  },
)

test.each([
  [
    { left: -1000, top: -800, width: 200, height: 100 },
    { right: 1234, bottom: 768 },
  ],
  [
    { left: 1200, top: 750, width: 200, height: 100 },
    { right: 16, bottom: 16 },
  ],
] as const)(
  'F48-AC43: Given an offscreen stage at %j, the entire page label stays inside the window',
  (stage, expected) => {
    expect(
      cornerOf(stage, { width: 1280, height: 800 }, { width: 30, height: 16 }),
    ).toEqual(expected)
  },
)
