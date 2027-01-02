import { describe, expect, test } from 'vitest'
import {
  deckAfterOf,
  deckMoreQuery,
  HOME_MORE_STEP,
  takeShown,
} from './home-more'
import { HOME_MORE_LIMIT, parseDeckPage, titlesLang } from './home-more-query'

const query = (search: string) =>
  Object.fromEntries(new URLSearchParams(search))

describe('the query of the next cards', () => {
  test('F44-AC13: Given the last slide a list shows, When it asks for eight more, Then the query names its keys and nine', () => {
    const search = deckMoreQuery(
      { at: 1700000000, handle: 'alice', slug: 'a' },
      8,
    )
    expect(query(search)).toEqual({
      at: '1700000000',
      handle: 'alice',
      slug: 'a',
      limit: '9',
    })
  })
})

describe('the cards a list shows of what came', () => {
  test('F44-AC13: Given one card more than the list shows, When it is cut, Then the list shows its cards and knows more stand after them', () => {
    expect(takeShown([1, 2, 3], 2)).toEqual({ cards: [1, 2], more: true })
  })

  test('F44-AC13: Given exactly as many as the list shows, When it is cut, Then nothing stands after them', () => {
    expect(takeShown([1, 2], 2)).toEqual({ cards: [1, 2], more: false })
  })

  test('F44-AC13: Given nothing, When it is cut, Then the list is empty and nothing stands after it', () => {
    expect(takeShown([], 2)).toEqual({ cards: [], more: false })
  })
})

describe('the page a route reads from the query', () => {
  test('Given no query, When a slide list reads it, Then it reads its own number of slides from the start', () => {
    expect(parseDeckPage({}, 8)).toEqual({ limit: 8, after: null })
  })

  test('F44-AC13: Given a query from deckMoreQuery, When a route reads it, Then it gets the same keys back', () => {
    const after = { at: 1700000000, handle: 'alice', slug: 'my-talk' }
    expect(
      parseDeckPage(query(deckMoreQuery(after, HOME_MORE_STEP)), 8),
    ).toEqual({
      limit: HOME_MORE_LIMIT,
      after,
    })
  })

  test.each([
    ['a limit of 0', 'limit=0'],
    ['a limit past one press', `limit=${HOME_MORE_LIMIT + 1}`],
    ['a limit that is not whole', 'limit=1.5'],
    ['a limit that is a word', 'limit=all'],
    ['an empty limit', 'limit='],
    ['only some of the keys', 'at=1&handle=alice'],
    ['a time that is a word', 'at=now&handle=alice&slug=a'],
    ['a negative time', 'at=-1&handle=alice&slug=a'],
    ['a handle no account can hold', 'at=1&handle=A%20B&slug=a'],
    ['an empty slug', 'at=1&handle=alice&slug='],
    ['an empty time', 'at=&handle=alice&slug=a'],
    ['a time of a space', 'at=%20&handle=alice&slug=a'],
    ['a time in hexadecimal', 'at=0x10&handle=alice&slug=a'],
    ['a time with an exponent', 'at=1e3&handle=alice&slug=a'],
    ['a limit with a sign', 'limit=%2B5'],
    [
      'a time past the safe integers',
      'at=99999999999999999999&handle=alice&slug=a',
    ],
  ])(
    'Given %s, When a slide list reads it, Then the query is refused',
    (_name, search) => {
      expect(parseDeckPage(query(search), 8)).toBeNull()
    },
  )

  test('Given the most one press asks for, When a route reads it, Then it is allowed', () => {
    expect(parseDeckPage({ limit: String(HOME_MORE_LIMIT) }, 8)).toEqual({
      limit: HOME_MORE_LIMIT,
      after: null,
    })
  })
})

describe('the sort keys of a card', () => {
  test('Given a slide card, When its sort keys are read, Then the time is back in seconds', () => {
    expect(
      deckAfterOf({
        publishedAt: new Date(1700000000_000).toISOString(),
        handle: 'alice',
        slug: 'talk',
      }),
    ).toEqual({ at: 1700000000, handle: 'alice', slug: 'talk' })
  })
})

test.each([
  [{ titles: 'en' }, 'en'],
  [{ titles: 'ja', lang: 'en' }, 'ja'],
  [{ lang: 'en' }, null],
  [{ titles: '' }, null],
  [{ titles: 'EN' }, null],
  [{ titles: 'fr' }, null],
  [{ titles: 'en,ja' }, null],
])(
  'F53-AC18: Given the query %o, When more slides are asked for, Then the language of their titles is %s, and nothing else in it is taken for one',
  (query, lang) => {
    expect(titlesLang(query)).toBe(lang)
  },
)
