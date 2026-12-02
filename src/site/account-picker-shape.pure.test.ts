import { expect, test } from 'vitest'
import { readPickerAccounts } from './account-picker-shape'

const account = {
  userId: '1',
  handle: 'haru',
  name: '春',
  avatarUrl: '/avatars/1?v=abc123',
}

test('Given public profile fields, the picker accepts matches, absent optional details and empty results', () => {
  const matches = [
    account,
    { ...account, handle: 'another-haru', name: null, avatarUrl: null },
  ]
  expect(readPickerAccounts(matches)).toEqual(matches)
  expect(readPickerAccounts([])).toEqual([])
})

test.each(
  [
    null,
    {},
    [null],
    [{ ...account, userId: 1 }],
    [{ ...account, name: {} }],
    [{ ...account, handle: 'a/b' }],
    [{ ...account, avatarUrl: 'https://external.example/face' }],
    [{ ...account, avatarUrl: '/avatars/a/../b' }],
  ].map((invalid) => ({ invalid })),
)(
  'Given a malformed search response, the picker rejects the whole list (%j)',
  ({ invalid }) => {
    expect(() => readPickerAccounts(invalid)).toThrow()
  },
)
