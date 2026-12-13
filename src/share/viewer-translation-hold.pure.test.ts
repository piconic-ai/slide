import { expect, test, vi } from 'vitest'
import { createHold, holdMark } from './viewer-translation-hold'

test('F50-AC33: Given a hold that expects a translation, When a page is waited for, Then it stays held and onHold is not told again', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.waiting()
  expect(onHold).not.toHaveBeenCalled()
})

test('F50-AC33: Given a hold that expects a translation, When a translation shows and the next page is waited for, Then it lets go and then holds again', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.translated()
  hold.waiting()
  expect(onHold.mock.calls).toEqual([[false], [true]])
})

test('F50-AC33: Given a hold that expects a translation, When a page is released, Then it lets go and later pages are not held', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.released()
  hold.waiting()
  expect(onHold.mock.calls).toEqual([[false]])
})

test('F50-AC33: Given a released hold, When a translation shows after all, Then the next pages are held again', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.released()
  hold.translated()
  hold.waiting()
  expect(onHold.mock.calls).toEqual([[false], [true]])
})

test('F50-AC33: Given a hold that expects nothing, When pages are waited for, Then it never holds', () => {
  const onHold = vi.fn()
  const hold = createHold(false, onHold)
  hold.waiting()
  hold.waiting()
  expect(onHold).not.toHaveBeenCalled()
})

test('F50-AC33: Given a hold that expects a translation, When it is let go, Then it shows the slides and still expects the next page to be translated', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.letGo()
  hold.waiting()
  expect(onHold.mock.calls).toEqual([[false], [true]])
})

test('F50-AC33: Given a released hold, When released again, Then onHold is not told twice', () => {
  const onHold = vi.fn()
  const hold = createHold(true, onHold)
  hold.released()
  hold.released()
  hold.translated()
  expect(onHold.mock.calls).toEqual([[false]])
})

test.each([
  ['a Japanese title and a reader in English', {}, '日本語の発表', 'en', ''],
  ['a Latin title and a reader in Japanese', {}, 'My talk', 'ja', ''],
  ['an English title and a reader in English', {}, 'My talk', 'en', undefined],
  [
    'a Japanese title and a reader in Japanese',
    {},
    '日本語の発表',
    'ja',
    undefined,
  ],
  ['an empty title', {}, '', 'en', undefined],
  ['translation switched off', null, '日本語の発表', 'en', undefined],
] as const)(
  'F50-AC33: Given %s, When the frame is marked, Then the mark is %j',
  (_name, translation, title, reader, mark) => {
    expect(holdMark(translation, title, reader)).toBe(mark)
  },
)
