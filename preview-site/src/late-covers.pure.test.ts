import { expect, test } from 'vitest'
import { heldBack } from './late-covers'

test('PRV-AC9: Given covers are made slow, When something is asked for, Then a cover takes one to four seconds and nothing else waits', () => {
  expect(
    [0, 0.5, 1].map((n) => heldBack('/covers/small/480/a.webp', n)),
  ).toEqual([1000, 2500, 4000])
  for (const path of ['/', '/@yuzu', '/avatars/910001', '/share.js'])
    expect(heldBack(path, 1)).toBe(0)
})
