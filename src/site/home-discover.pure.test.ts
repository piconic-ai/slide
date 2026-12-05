import { describe, expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import {
  carouselPeople,
  toDiscoverCommunity,
  toDiscoverPerson,
  toFollowingDecks,
  type FollowingSlide,
} from './home-discover'

const slide = (
  over: Partial<FollowingSlide> & Pick<FollowingSlide, 'viaPerson'>,
): FollowingSlide => ({
  handle: handleSchema.parse('alice'),
  slug: deckSlugSchema.parse('talk'),
  title: null,
  readyAt: 1_700_000_000,
  deploymentId: '7ae11c67-633f-4f21-b2b1-80af84107421',
  coverPath: null,
  authorAvatarUrl: '/avatars/u1?v=g',
  community: null,
  ...over,
})

describe('toFollowingDecks', () => {
  test('F44-AC7: Given a slide through a community, When it is drawn, Then the card names the community and links its page', () => {
    const [deck] = toFollowingDecks(
      [
        slide({
          viaPerson: false,
          community: {
            handle: handleSchema.parse('kanagawapm'),
            name: '<b>Kanagawa.pm</b> 🐪',
            color: 'navy',
          },
        }),
      ],
      null,
    )
    expect(deck?.source).toEqual({
      kind: 'community',
      name: '<b>Kanagawa.pm</b> 🐪',
      href: '/@kanagawapm',
      color: 'navy',
    })
    expect(deck?.href).toBe('/@alice/talk')
  })

  test('F44-AC7: Given a slide of a followed author, When it is drawn, Then its source is the person', () => {
    expect(
      toFollowingDecks([slide({ viaPerson: true })], null)[0]?.source,
    ).toEqual({ kind: 'person' })
  })

  test('Given a slide with no source, When it is drawn, Then it is left out and the others keep their order', () => {
    const decks = toFollowingDecks(
      [
        slide({ viaPerson: true, slug: deckSlugSchema.parse('one') }),
        slide({ viaPerson: false, slug: deckSlugSchema.parse('none') }),
        slide({ viaPerson: true, slug: deckSlugSchema.parse('two') }),
      ],
      null,
    )
    expect(decks.map((deck) => deck.slug)).toEqual(['one', 'two'])
  })

  test('Given an empty list, When it is drawn, Then it is empty', () => {
    expect(toFollowingDecks([], null)).toEqual([])
  })

  test('Given a slide cited twice, When it is drawn, Then the count comes with it', () => {
    const [deck] = toFollowingDecks(
      [slide({ viaPerson: true })],
      null,
      new Map([['alice/talk', 2]]),
    )
    expect(deck?.citedBy).toBe(2)
  })
})

describe('toDiscoverPerson', () => {
  const person = {
    userId: '1',
    handle: handleSchema.parse('bob'),
    avatarUrl: '/avatars/1?v=n',
    followedByViewer: false,
    followsViewer: false,
  }

  test('F44-AC19: Given a person with an emoji name, When they are drawn, Then the initial is the whole emoji', () => {
    expect(toDiscoverPerson({ ...person, name: '🐪 Camel' })).toMatchObject({
      name: '🐪 Camel',
      initial: '🐪',
      href: '/@bob',
    })
  })

  test('F44-AC19: Given a person without a name or with a blank one, When they are drawn, Then the handle stands for the name', () => {
    expect(toDiscoverPerson({ ...person, name: null })).toMatchObject({
      name: 'bob',
      initial: 'B',
    })
  })

  test('F44-AC19: Given a person, When they are drawn, Then only the fields of the card come', () => {
    expect(
      Object.keys(toDiscoverPerson({ ...person, name: 'Bob' })).sort(),
    ).toEqual([
      'avatarUrl',
      'following',
      'followsYou',
      'handle',
      'href',
      'initial',
      'name',
    ])
  })

  test.each([true, false])(
    'F44-AC32: Given a person who follows the reader: %s, When they are drawn, Then the card only carries it as followsYou',
    (followsViewer) => {
      expect(
        toDiscoverPerson({ ...person, name: 'Bob', followsViewer }).followsYou,
      ).toBe(followsViewer)
    },
  )

  test.each([true, false])(
    'F44-AC17: Given a person the reader follows: %s, When they are drawn, Then the card carries it as following',
    (followedByViewer) => {
      expect(
        toDiscoverPerson({ ...person, name: 'Bob', followedByViewer })
          .following,
      ).toBe(followedByViewer)
    },
  )
})

describe('carouselPeople', () => {
  const people = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ handle: `${prefix}${i}` }))
  const handles = (list: readonly { handle: string }[]) =>
    list.map((person) => person.handle)

  test('F44-AC17: Given a reader who follows nobody, When the carousel is filled, Then the newest people they do not follow come, up to the limit', () => {
    expect(handles(carouselPeople(people('n', 15), [], 12))).toEqual(
      handles(people('n', 12)),
    )
  })

  test('F44-AC17: Given a reader who follows everyone, When the carousel is filled, Then the people they follow fill it', () => {
    expect(handles(carouselPeople([], people('f', 15), 12))).toEqual(
      handles(people('f', 12)),
    )
  })

  test('F44-AC17: Given fewer than the limit not followed, When the carousel is filled, Then they come first and the followed fill the rest in their order', () => {
    expect(handles(carouselPeople(people('n', 2), people('f', 3), 4))).toEqual([
      'n0',
      'n1',
      'f0',
      'f1',
    ])
  })

  test('F44-AC17: Given exactly the limit not followed, When the carousel is filled, Then no followed person comes', () => {
    expect(
      handles(carouselPeople(people('n', 12), people('f', 5), 12)),
    ).toEqual(handles(people('n', 12)))
  })

  test('F44-AC17: Given nobody on either side, When the carousel is filled, Then it is empty', () => {
    expect(carouselPeople([], [], 12)).toEqual([])
  })

  test('F44-AC17: Given a person on both sides (followed between the two reads), When the carousel is filled, Then they stand once, where the first list put them', () => {
    expect(
      handles(
        carouselPeople(
          [{ handle: 'bob' }, { handle: 'carol' }],
          [{ handle: 'bob' }, { handle: 'dave' }],
          12,
        ),
      ),
    ).toEqual(['bob', 'carol', 'dave'])
  })

  test('Given a limit of zero, When the carousel is filled, Then it is empty', () => {
    expect(carouselPeople(people('n', 3), people('f', 3), 0)).toEqual([])
  })
})

describe('toDiscoverCommunity', () => {
  test('F44-AC20: Given a community, When it is drawn, Then the card holds its handle, name, description, link and logo', () => {
    expect(
      toDiscoverCommunity({
        id: 7,
        handle: handleSchema.parse('kanagawapm'),
        name: 'Kanagawa.pm',
        description: '',
        color: 'navy',
        logoAt: null,
        coverAt: null,
        createdAt: 5,
      }),
    ).toMatchObject({
      handle: 'kanagawapm',
      name: 'Kanagawa.pm',
      description: '',
      href: '/@kanagawapm',
      logo: { kind: 'initial', letter: 'K' },
    })
  })
})
