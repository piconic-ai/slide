import { describe, expect, test } from 'vitest'
import {
  HOME_SSR_CARDS,
  HOME_TIMELINE_FIRST,
  carouselPlace,
  coverLoading,
  timelineItems,
  timelineSegments,
  sourceOf,
  timelineInitialQuery,
  initialTimelineReply,
  type TimelineItem,
} from './home-timeline'

const decks = (count: number, from = 1) =>
  Array.from({ length: count }, (_, index) => `deck-${from + index}`)

const both = { gatherings: false, people: true, communities: true }
const none = { gatherings: false, people: false, communities: false }

/** The items as a short line: the deck numbers and each carousel's initial. */
const line = (items: readonly TimelineItem<string>[]) =>
  items
    .map((item) =>
      item.kind === 'deck'
        ? item.deck.replace('deck-', '')
        : item.carousel.charAt(0).toUpperCase(),
    )
    .join(' ')

describe('the first timeline request', () => {
  test('F44-AC36: Given two initial slides from the same second, When asking for the rest of the twelve, Then the last handle and slug mark the cursor and an eleventh row detects more', () => {
    const rows = ['aa', 'zz'].map((slug) => ({
      publishedAt: '1970-01-01T00:00:09Z',
      handle: 'alice',
      slug,
    }))
    expect(timelineInitialQuery(rows)).toBe(
      '?at=9&handle=alice&slug=zz&limit=11',
    )
  })

  test('F44-AC35, F44-AC36: Given a full first HTML of twelve slides, When the client goes on, Then it asks only whether one more stands after the last', () => {
    const rows = Array.from({ length: HOME_SSR_CARDS }, (_, index) => ({
      publishedAt: `1970-01-01T00:00:${String(59 - index).padStart(2, '0')}Z`,
      handle: 'alice',
      slug: `talk-${index}`,
    }))
    expect(HOME_SSR_CARDS).toBe(HOME_TIMELINE_FIRST)
    expect(timelineInitialQuery(rows)).toBe(
      '?at=48&handle=alice&slug=talk-11&limit=1',
    )
    expect(initialTimelineReply(rows, false)).toBeUndefined()
    expect(initialTimelineReply(rows.slice(1), false)).toEqual([])
  })

  test('F44-AC36: Given an empty or incomplete server page, When deciding whether to fetch, Then only an unseeded tab needs its first request', () => {
    expect(initialTimelineReply([], false)).toEqual([])
    expect(initialTimelineReply(['only'], false)).toEqual([])
    expect(initialTimelineReply(undefined, true)).toBeNull()
    expect(initialTimelineReply(undefined, false)).toBeUndefined()
    expect(timelineInitialQuery(undefined)).toBe('?limit=13')
  })
})

describe('timelineItems', () => {
  test.each([
    [12, '1 2 G 3 4 P 5 6 7 8 9 10 C 11 12'],
    [2, '1 2 G P C'],
    [1, '1 G P C'],
    [0, 'G P C'],
  ] as const)(
    'F44-AC15, F44-AC16: Given %i slides and all three carousels, When more slides arrive, Then the first page keeps its order',
    (count, expected) => {
      expect(
        line(
          timelineItems(decks(count), decks(1, 100), {
            ...both,
            gatherings: true,
          }),
        ),
      ).toBe(expected + ' 100')
    },
  )

  test('F44-AC15: Given twelve slides, When both carousels have people, Then people stand after the 4th slide and communities after the 10th', () => {
    expect(line(timelineItems(decks(12), [], both))).toBe(
      '1 2 3 4 P 5 6 7 8 9 10 C 11 12',
    )
  })

  test('F44-AC15: Given exactly four slides, When the carousels are set in, Then people stand at their place and communities after the last slide', () => {
    expect(line(timelineItems(decks(4), [], both))).toBe('1 2 3 4 P C')
  })

  test('F44-AC15: Given three slides, When both carousels are present, Then both stand after the last slide, people first', () => {
    expect(line(timelineItems(decks(3), [], both))).toBe('1 2 3 P C')
  })

  test('F44-AC15: Given no slide, When both carousels are present, Then the carousels stand alone, people first', () => {
    expect(line(timelineItems([], [], both))).toBe('P C')
  })

  test('F44-AC15: Given six slides, When only the communities have anything to show, Then they stand after the last slide and the people leave no place', () => {
    expect(
      line(timelineItems(decks(6), [], { ...none, communities: true })),
    ).toBe('1 2 3 4 5 6 C')
  })

  test('F44-AC23: Given nothing for either carousel, When items are made, Then only the slides remain', () => {
    expect(line(timelineItems(decks(12), [], none))).toBe(
      '1 2 3 4 5 6 7 8 9 10 11 12',
    )
    expect(line(timelineItems([], [], none))).toBe('')
  })

  test('F44-AC16: Given slides added by "show more", When items are made, Then they follow everything and take no carousel', () => {
    expect(line(timelineItems(decks(12), decks(100, 13), both))).toBe(
      `1 2 3 4 P 5 6 7 8 9 10 C 11 12 ${decks(100, 13)
        .map((name) => name.replace('deck-', ''))
        .join(' ')}`,
    )
  })

  test('F44-AC16: Given fewer slides than a place and some added, When items are made, Then the carousels stand before the added slides, so they do not move', () => {
    expect(line(timelineItems(decks(3), decks(2, 4), both))).toBe(
      '1 2 3 P C 4 5',
    )
  })

  test('Given the same input, When items are made twice, Then the answers are equal and the input is not changed', () => {
    const first = decks(5)
    const added = decks(2, 6)
    expect(timelineItems(first, added, both)).toEqual(
      timelineItems(first, added, both),
    )
    expect(first).toEqual(decks(5))
    expect(added).toEqual(decks(2, 6))
  })
})

describe('sourceOf', () => {
  const community = {
    name: 'Kanagawa.pm 🐪',
    href: '/@kanagawapm',
    color: 'navy' as const,
  }

  test('F44-AC7: Given a slide of a followed author only, When its source is read, Then it is the followed person', () => {
    expect(sourceOf({ person: true, community: null })).toEqual({
      kind: 'person',
    })
  })

  test('F44-AC7: Given a slide of a followed community only, When its source is read, Then it is that community', () => {
    expect(sourceOf({ person: false, community })).toEqual({
      kind: 'community',
      ...community,
    })
  })

  test('F44-AC7: Given a slide of a followed author that is also in a followed community, When its source is read, Then the community is shown', () => {
    expect(sourceOf({ person: true, community })).toMatchObject({
      kind: 'community',
      name: community.name,
    })
  })

  test('Given a slide that is neither, When its source is read, Then there is none', () => {
    expect(sourceOf({ person: false, community: null })).toBeNull()
  })
})

describe('timelineSegments', () => {
  const cut = (count: number) =>
    timelineSegments(decks(count))
      .map((segment) =>
        segment.map((entry) => entry.deck.replace('deck-', '')).join(' '),
      )
      .join(' | ')

  test.each([
    [12, '1 2 | 3 4 | 5 6 7 8 9 10 | 11 12'],
    [10, '1 2 | 3 4 | 5 6 7 8 9 10 | '],
    [3, '1 2 | 3 |  | '],
    [2, '1 2 |  |  | '],
    [1, '1 |  |  | '],
    [0, ' |  |  | '],
  ] as const)(
    'F44-AC15: Given %i first slides, When they are cut where the carousels stand, Then gatherings, people and communities each keep a place, in that order',
    (count, expected) => {
      expect(cut(count)).toBe(expected)
    },
  )

  test('F44-AC35: Given twelve first slides, When they are cut, Then only the first cover is read first, the second at once and the rest lazily', () => {
    expect(
      timelineSegments(decks(12)).flatMap((segment) =>
        segment.map((entry) => entry.cover),
      ),
    ).toEqual(['first', 'eager', ...Array<string>(10).fill('lazy')])
  })
})

describe('coverLoading', () => {
  test.each([
    [0, 'first'],
    [1, 'eager'],
    [2, 'lazy'],
    [99, 'lazy'],
  ] as const)(
    'F44-AC35: Given the cover at %i, When its loading is chosen, Then it is %s',
    (index, expected) => {
      expect(coverLoading(index)).toBe(expected)
    },
  )
})

describe('carouselPlace', () => {
  const all = { carousels: true, failed: false }
  const discover = { gatherings: [], people: ['bob'], communities: [] }

  test('F44-AC36: Given the carousel data on its way, When the place is chosen, Then it is held', () => {
    expect(carouselPlace('people', all, undefined)).toBe('held')
  })

  test('F44-AC15, F44-AC23: Given the carousel data, When the place is chosen, Then a carousel with cards shows and one without gives its place up', () => {
    expect(carouselPlace('people', all, discover)).toBe('shown')
    expect(carouselPlace('communities', all, discover)).toBe('none')
    expect(carouselPlace('gatherings', all, discover)).toBe('none')
    expect(
      carouselPlace('gatherings', all, { people: [], communities: [] }),
    ).toBe('none')
  })

  test('F44-AC16, F44-AC36: Given a timeline without carousels or carousel data that could not be read, When the place is chosen, Then no place is held', () => {
    expect(
      carouselPlace('people', { ...all, carousels: false }, undefined),
    ).toBe('none')
    expect(carouselPlace('people', { ...all, failed: true }, undefined)).toBe(
      'none',
    )
    expect(
      carouselPlace('people', { ...all, carousels: false }, discover),
    ).toBe('none')
  })
})
