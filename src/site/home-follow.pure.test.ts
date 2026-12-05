import { describe, expect, test } from 'vitest'
import {
  followingNow,
  followListStale,
  followPromptKind,
  followRequest,
  followVersioned,
} from './home-follow'

describe('followRequest', () => {
  test.each([
    ['person', false, '/follows', { handle: 'bob', slide: '/' }],
    ['person', true, '/follows/bob/release', { handle: 'bob', slide: '/' }],
    ['community', false, '/communities/follows', { handle: 'bob', back: '/' }],
    [
      'community',
      true,
      '/communities/follows/release',
      { handle: 'bob', back: '/' },
    ],
  ] as const)(
    'F44-AC21: Given a %s with release=%s, When the request is made, Then it goes to %s with the fields of that form',
    (kind, release, path, fields) => {
      expect(followRequest(kind, 'bob', release)).toEqual({ path, fields })
    },
  )

  test('Given a handle with characters a path must escape, When the release is made, Then the path is escaped and the field is not', () => {
    const request = followRequest('person', 'a/b?c', true)
    expect(request.path).toBe('/follows/a%2Fb%3Fc/release')
    expect(request.fields.handle).toBe('a/b?c')
  })

  test('F44-AC22: Given each kind, When the sign-in prompt is chosen, Then a person gets "follow" and a community "follow-community"', () => {
    expect(followPromptKind('person')).toBe('follow')
    expect(followPromptKind('community')).toBe('follow-community')
  })
})

describe('followListStale', () => {
  test('F44-AC26: Given no follow changed, When the tab is in view, Then the list is current', () => {
    expect(followListStale(0, 0, true)).toBe(false)
  })
  test('F44-AC26: Given a follow changed, When the tab is not in view, Then the list is left alone', () => {
    expect(followListStale(2, 0, false)).toBe(false)
  })
  test('F44-AC26: Given a follow changed, When the tab comes into view, Then the list is stale, and current once asked at that count', () => {
    expect(followListStale(1, 0, true)).toBe(true)
    expect(followListStale(1, 1, true)).toBe(false)
  })
})

describe('followVersioned', () => {
  test('F44-AC26: Given no follow changed, When the address is made, Then it is left as it is', () => {
    expect(followVersioned('/api/home/following-slides?limit=12', 0)).toBe(
      '/api/home/following-slides?limit=12',
    )
  })
  test('F44-AC26: Given follows changed, When the address is made, Then it differs for each count and keeps its own query', () => {
    expect(followVersioned('/api/home/following-slides?limit=12', 1)).toBe(
      '/api/home/following-slides?limit=12&follows=1',
    )
    expect(followVersioned('/x?limit=12', 2)).not.toBe(
      followVersioned('/x?limit=12', 1),
    )
  })
})

describe('followingNow', () => {
  test.each([true, false])(
    'F44-AC17: Given no press on a card that came with following=%s, When its button is drawn, Then it stands at that',
    (initial) => {
      expect(followingNow({}, 'person:bob', initial)).toBe(initial)
    },
  )

  test.each([
    [true, false],
    [false, true],
    [true, true],
    [false, false],
  ])(
    'F44-AC21: Given a card that came with following=%s and a saved press of %s, When its button is drawn, Then the press wins',
    (initial, saved) => {
      expect(followingNow({ 'person:bob': saved }, 'person:bob', initial)).toBe(
        saved,
      )
    },
  )

  test('Given a press saved for another card or kind, When a card is drawn, Then it keeps its own state', () => {
    const saved = { 'community:bob': true, 'person:carol': true }
    expect(followingNow(saved, 'person:bob', false)).toBe(false)
  })
})
