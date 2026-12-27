import { expect, test } from 'vitest'
import { returnToShare } from '../share/path'
import { addressPage, reportedPage } from './viewer-note'

test.each([
  [undefined, null],
  ['/@alice', null],
  ['/@alice/talk', 1],
  ['/@alice/talk/9999', 9999],
  ['/@alice/talk/10000', null],
] as const)(
  'F48-AC89/AC13: Given report %s, when starting a note, then its page is %s',
  (path, page) => {
    expect(reportedPage(path)).toBe(page)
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
