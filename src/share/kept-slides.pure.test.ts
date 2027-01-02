import { expect, test } from 'vitest'
import { pageHashOf } from '../translations/page-key'
import type { StoredTranslation } from '../translations/store'
import { areAmong, keptPagesOf, openKept, parseKeptPages } from './kept-slides'

const said = (...texts: string[]): StoredTranslation => ({
  kind: 'translated',
  texts,
})
const none: StoredTranslation = { kind: 'untranslatable' }
/** What a browser has of them, by way of the page. */
const sent = (kept: ReadonlyMap<string, StoredTranslation>) =>
  JSON.stringify(keptPagesOf(kept))

test('F50-AC288: Given translations of pages that go with a page, When each is looked up by the hash of its own words, Then it comes back, also that there is none to make, and by other words nothing does', async () => {
  const stars = await pageHashOf(['星'])
  const code = await pageHashOf(['npm install'])
  const texts = ['Stars </script>', '🐈‍⬛ & "cats"']
  const pages = parseKeptPages(
    sent(
      new Map([
        [stars, said(...texts)],
        [code, none],
      ]),
    ),
  )
  expect(openKept(pages, stars)).toEqual(texts)
  expect(openKept(pages, code)).toBeNull()
  expect(openKept(pages, await pageHashOf(['月']))).toBeUndefined()
})

test('F50-AC288: Given a page whose words nobody here has any more, When its translation went along all the same, Then neither it nor the hash that opens it can be read in what was sent', async () => {
  const gone = await pageHashOf(['来期の計画'])
  const json = sent(new Map([[gone, said('Plans for next year')]]))
  expect(json).not.toMatch(/Plans|next|year/)
  expect(json).not.toContain(gone)
  expect(json).not.toContain('<')
  const [name, locked] = Object.entries(parseKeptPages(json))[0]!
  for (const guess of [name, name.repeat(2), locked])
    expect(openKept(parseKeptPages(json), guess)).toBeUndefined()
})

test('F50-AC288: Given texts of any length around the size of a block, When they are sent and opened, Then not a letter is lost', async () => {
  for (const length of [1, 27, 28, 29, 59, 60, 61, 1000]) {
    const text = '訳'.repeat(length) + 'a'.repeat(length % 3)
    const hash = await pageHashOf([text])
    const pages = parseKeptPages(sent(new Map([[hash, said(text)]])))
    expect(openKept(pages, hash), String(length)).toEqual([text])
  }
})

test('F50-AC288: Given an answer with a blank text, or more than fits, When pages are sent, Then the first is left out, and of the others those that no longer fit', () => {
  const hash = (n: number) => String(n).repeat(64)
  const long = 'x'.repeat(15_000)
  const pages = keptPagesOf(
    new Map([
      [hash(1), said('Fine', '  ')],
      [hash(2), said(long)],
      [hash(3), said(long)],
      [hash(4), none],
    ]),
  )
  expect([1, 2, 3, 4].map((n) => openKept(pages, hash(n)))).toEqual([
    undefined,
    [long],
    undefined,
    null,
  ])
})

test('F50-AC301: Given what the page that is opened may say, When it is asked whether one of it goes along translated, Then neither what has no translation does, nor what is unknown, is empty or no longer fits', () => {
  const hash = (n: number) => String(n).repeat(64)
  const long = 'x'.repeat(15_000)
  const kept = new Map([
    [hash(1), said(long)],
    [hash(2), said(long)],
    [hash(3), none],
    [hash(4), said('')],
    [hash(5), said('Stars')],
  ])
  const pages = keptPagesOf(kept)
  const comes = (...of: number[]) => areAmong(pages, of.map(hash), kept)
  expect([1, 2, 3, 4, 5, 6].map((n) => comes(n))).toEqual([
    true,
    false,
    false,
    false,
    true,
    false,
  ])
  expect(comes()).toBe(false)
  // It may say one thing or another.
  expect(comes(3, 5)).toBe(true)
  expect(areAmong({}, [hash(5)], kept)).toBe(false)
})

test('F50-AC288: Given anything else where the pages should be, When it is read, Then nothing is known, and nothing breaks', async () => {
  for (const text of [
    null,
    undefined,
    '',
    '{',
    'null',
    '[]',
    '42',
    '"a"',
    '{"a":1}',
  ])
    expect(parseKeptPages(text)).toEqual({})
  const hash = await pageHashOf(['星'])
  const [[name]] = Object.entries(keptPagesOf(new Map([[hash, none]])))
  for (const locked of ['', '%', 'AAAA', btoa('{}')])
    expect(openKept({ [name!]: locked }, hash)).toBeUndefined()
})

test('F50-AC288: Given as many short answers as three pages may have, which fit but for their names, When pages are sent, Then all that stands in the page is within 32 KB, and the first of them are there', () => {
  const hash = (n: number) => String(n).padStart(64, '0')
  const text = 'x'.repeat(401)
  const json = sent(
    new Map(Array.from({ length: 60 }, (_, n) => [hash(n), said(text)])),
  )
  expect(json.length).toBeLessThanOrEqual(32 * 1024)
  // One more would not fit.
  expect(json.length).toBeGreaterThan(32 * 1024 - 600)
  const pages = parseKeptPages(json)
  expect(openKept(pages, hash(0))).toEqual([text])
  expect(openKept(pages, hash(59))).toBeUndefined()
})
