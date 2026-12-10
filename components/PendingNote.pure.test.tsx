import { expect, test } from 'vitest'
import { PendingNote } from './PendingNote'

test('Given an unfinished frame, When rendered, Then it preserves the markup', () => {
  expect(String(<PendingNote />)).toBe(
    '<p class="pending-note">準備中です。</p>',
  )
})
