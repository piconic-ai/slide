import { expect, test } from 'vitest'
import { editNoticeOf, lineOf } from './edit-notice'

test.each([
  ['saved', null],
  ['logo', 'logo'],
  ['logo-removed', 'logo'],
  ['logo-refused', 'logo'],
  ['cover', 'cover'],
  ['cover-removed', 'cover'],
  ['cover-refused', 'cover'],
  ['admin-added', 'admins'],
  ['admin-already', 'admins'],
  ['admin-unknown', 'admins'],
  ['admin-removed', 'admins'],
  ['admin-last', 'admins'],
  ['delete-mismatch', 'delete'],
])(
  'F30-AC105: Given the notice %s of an address, When its line is looked up, Then it is %s',
  (notice, line) => {
    expect(editNoticeOf(notice)).toBe(notice)
    expect(lineOf(editNoticeOf(notice))).toBe(line)
  },
)

test.each([
  undefined,
  '',
  'admin',
  'image-refused',
  '<b>',
  'moderator-added',
  'toString',
])(
  'F30-AC105: Given %j, which is no notice of this page, When it is read, Then there is none, and no line to open',
  (value) => {
    expect(editNoticeOf(value)).toBeNull()
    expect(lineOf(editNoticeOf(value))).toBeNull()
  },
)
