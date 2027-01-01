import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keptByPage } from './kept-by-page-client'

/** What the tab keeps, as a browser does. */
function storage(stored = new Map<string, string>()) {
  vi.stubGlobal('sessionStorage', {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, value: string) => stored.set(name, value),
  })
  return stored
}
beforeEach(() => void storage())
afterEach(() => vi.unstubAllGlobals())

test('F53-AC22: Given more pages than a tab keeps, When another document reads them, Then it finds the last fifty, those kept anew among them', () => {
  const pages = keptByPage('places')
  for (let n = 0; n < 60; n += 1) pages.keep(`page ${n}`, n)
  pages.keep('page 3', 'anew')

  const read = keptByPage('places')
  expect(read.of('page 3')).toBe('anew')
  expect(read.of('page 59')).toBe(59)
  expect(read.of('page 11')).toBe(11)
  expect(read.of('page 10')).toBeUndefined()
  expect(read.of(undefined)).toBeUndefined()
  // Under another name nothing is kept.
  expect(keptByPage('rows').of('page 59')).toBeUndefined()
})

test('F53-AC22: Given a page that the browser kept while the reader went on to another, When it is left once more, Then what the other one kept is still there', () => {
  const first = keptByPage('places')
  first.keep('first', 1)
  const second = keptByPage('places')
  second.keep('second', 2)
  first.keep('first', 3)
  expect(first.of('second')).toBe(2)
  const third = keptByPage('places')
  expect([third.of('first'), third.of('second')]).toEqual([3, 2])
})

test.each(['', '{', '{}', 'null', '7', '[null, 1, "a"]'])(
  'F53-AC22: Given "%s" where the pages are kept, When they are read, Then there are none, and others can be kept',
  (text) => {
    storage(new Map([['places', text]]))
    const pages = keptByPage('places')
    expect(pages.of('page')).toBeUndefined()
    pages.keep('page', 1)
    expect(keptByPage('places').of('page')).toBe(1)
  },
)

test('F53-AC22: Given a browser that keeps nothing for a page, When something is kept, Then this document has it all the same', () => {
  const refuse = () => {
    throw new DOMException('no', 'SecurityError')
  }
  vi.stubGlobal('sessionStorage', { getItem: refuse, setItem: refuse })
  const pages = keptByPage('places')
  pages.keep('page', 1)
  expect(pages.of('page')).toBe(1)
})
