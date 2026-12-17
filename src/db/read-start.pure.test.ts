import { describe, expect, test } from 'vitest'
import {
  BOOKMARK_COOKIE,
  bookmarkCookieOf,
  keepsBookmark,
  onlyReads,
  parseBookmark,
  readStartOf,
  sessionConstraintOf,
  type ReadFacts,
} from './read-start'

const bookmark = '00000085-0000024c-00004c6d-8e61117bf38d7adb71b934ebbf891683'

const facts = (overrides: Partial<ReadFacts>): ReadFacts => ({
  origin: 'management',
  method: 'GET',
  path: '/',
  authorization: false,
  signedIn: false,
  previewCookie: false,
  bookmark: null,
  ...overrides,
})

describe('readStartOf', () => {
  test.each(['GET', 'HEAD', 'get'])(
    'F51-AC1: Given a %s on the management origin with no bookmark, When its reads start, Then they start at the nearest copy',
    (method) => {
      expect(readStartOf(facts({ method }))).toEqual({ kind: 'nearest' })
    },
  )

  test.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
    'F51-AC3: Given a %s on the management origin, When its reads start, Then they start at the primary, even with a bookmark',
    (method) => {
      expect(readStartOf(facts({ method, bookmark }))).toEqual({
        kind: 'primary_first',
      })
    },
  )

  test.each([
    ['a token', { authorization: true }],
    ['a token and a bookmark', { authorization: true, bookmark }],
    ['the address of a file for an agent', { path: '/mcp/files/abc' }],
  ])(
    'F51-AC11: Given a GET with %s, When its reads start, Then they start at the primary',
    (_, overrides) => {
      expect(readStartOf(facts(overrides))).toEqual({ kind: 'primary_first' })
    },
  )

  test.each(['/mcp/files', '/mcp/filesx/abc', '/help/mcp/files/abc'])(
    'Given the path %s, When its reads start, Then it is no file of an agent and starts at the nearest copy',
    (path) => {
      expect(readStartOf(facts({ path }))).toEqual({ kind: 'nearest' })
    },
  )

  test('F51-AC4: Given a GET with the bookmark of a write, When its reads start, Then they read nothing older than the bookmark', () => {
    expect(readStartOf(facts({ bookmark }))).toEqual({
      kind: 'after',
      bookmark,
    })
  })

  test.each(['GET', 'POST'])(
    'F51-AC2: Given a %s on a deployment origin with no preview cookie, When its reads start, Then they start at the nearest copy',
    (method) => {
      expect(readStartOf(facts({ origin: 'content', method }))).toEqual({
        kind: 'nearest',
      })
    },
  )

  test('F51-AC5: Given the owner preview cookie on a deployment origin, When its reads start, Then they read the primary', () => {
    expect(
      readStartOf(facts({ origin: 'content', previewCookie: true, bookmark })),
    ).toEqual({ kind: 'primary' })
  })

  test.each(['GET', 'POST'])(
    'F51-AC6: Given a %s on the operator host, When its reads start, Then they read the primary, whatever cookies came',
    (method) => {
      expect(
        readStartOf(
          facts({ origin: 'operator', method, bookmark, previewCookie: true }),
        ),
      ).toEqual({ kind: 'primary' })
    },
  )
})

test.each([
  [{ kind: 'primary_first' } as const, 'first-primary'],
  [{ kind: 'nearest' } as const, 'first-unconstrained'],
  [{ kind: 'after', bookmark } as const, bookmark],
])(
  'Given the start %o, When a session opens, Then withSession receives %s',
  (start, constraint) => {
    expect(sessionConstraintOf(start)).toBe(constraint)
  },
)

test.each([
  ['management', true, true, false, true],
  ['management', true, false, true, true],
  ['management', true, false, false, false],
  ['management', false, true, true, false],
  ['content', true, true, true, false],
  ['operator', true, true, true, false],
] as const)(
  'F51-AC4: Given a %s request that wrote: %s, signed in: %s, signing in: %s, When it is answered, Then the bookmark is kept: %s',
  (origin, wrote, signedIn, signsIn, kept) => {
    expect(keepsBookmark({ origin, signedIn }, { wrote, signsIn })).toBe(kept)
  },
)

test.each([
  ['select 1', true],
  ['  SELECT * FROM decks', true],
  ['with a as (select 1) select * from a', true],
  ['insert into notes values (1)', false],
  ['update "decks" set x = 1', false],
  ['delete from notes', false],
  ['selection', false],
])('Given %o, When classified, Then it only reads: %s', (query, expected) => {
  expect(onlyReads(query)).toBe(expected)
})

describe('parseBookmark', () => {
  test('Given a bookmark of D1, When parsed, Then it is kept', () => {
    expect(parseBookmark(bookmark)).toBe(bookmark)
  })

  test.each([
    ['missing', undefined],
    ['empty', ''],
    ['a constraint', 'first-primary'],
    ['an identifier of a person', 'user-0123456789abcdef'],
    ['uppercase', bookmark.toUpperCase()],
    ['one part short', '00000085-0000024c-8e61117bf38d7adb71b934ebbf891683'],
    ['trailing text', `${bookmark}; Domain=example.com`],
  ])('F51-AC9: Given %s, When parsed, Then nothing is kept', (_, value) => {
    expect(parseBookmark(value)).toBeNull()
  })
})

describe('bookmarkCookieOf', () => {
  test('F51-AC9: Given a bookmark, When kept, Then the cookie holds only it, for this host and for five minutes', () => {
    expect(bookmarkCookieOf(bookmark)).toBe(
      `${BOOKMARK_COOKIE}=${bookmark}; Max-Age=300; Path=/; HttpOnly; Secure; SameSite=Lax`,
    )
  })

  test.each([null, '', 'first-primary'])(
    'Given %o, When kept, Then no cookie is set',
    (value) => {
      expect(bookmarkCookieOf(value)).toBeNull()
    },
  )
})
