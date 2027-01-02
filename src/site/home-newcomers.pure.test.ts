import { NO_WORDS } from '../translations/shown-words'
import { describe, expect, test } from 'vitest'
import { handleSchema } from '../share/handle'
import { peopleToShow, toHomeCommunity, toHomePerson } from './home-newcomers'

describe('toHomePerson', () => {
  const person = {
    userId: '1',
    handle: handleSchema.parse('bob'),
    avatarUrl: '/avatars/1?v=n',
    followedByViewer: false,
    followsViewer: false,
  }

  test('F44-AC46: Given a person with an emoji name, When they are drawn, Then the initial is the whole emoji', () => {
    expect(toHomePerson({ ...person, name: '🐪 Camel' })).toEqual({
      handle: 'bob',
      name: '🐪 Camel',
      href: '/@bob',
      avatarUrl: '/avatars/1?v=n',
      initial: '🐪',
      followsYou: false,
      following: false,
    })
  })

  test('F44-AC46: Given a person without a name, When they are drawn, Then the handle stands for it', () => {
    expect(toHomePerson({ ...person, name: null })).toMatchObject({
      name: 'bob',
      initial: 'B',
    })
  })

  test.each([
    [true, false],
    [false, true],
  ])(
    'F44-AC17, F44-AC32: Given a person who follows the reader: %s, and whom the reader follows: %s, When they are drawn, Then both are told apart',
    (followsViewer, followedByViewer) => {
      expect(
        toHomePerson({
          ...person,
          name: 'Bob',
          followsViewer,
          followedByViewer,
        }),
      ).toMatchObject({
        followsYou: followsViewer,
        following: followedByViewer,
      })
    },
  )
})

describe('peopleToShow', () => {
  const people = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ handle: `${prefix}${i}` }))

  test.each([
    ['nobody they follow', people('n', 15), [], 12, people('n', 12)],
    ['only people they follow', [], people('f', 15), 12, people('f', 12)],
    [
      'fewer than the limit they do not follow',
      people('n', 2),
      people('f', 3),
      4,
      [...people('n', 2), ...people('f', 2)],
    ],
    [
      'exactly the limit they do not follow',
      people('n', 12),
      people('f', 5),
      12,
      people('n', 12),
    ],
    ['nobody', [], [], 12, []],
    ['a limit of zero', people('n', 3), people('f', 3), 0, []],
  ])(
    'F44-AC17: Given a reader with %s, When the row is filled, Then those they do not follow come first and the others fill it up',
    (_, others, followed, limit, shown) => {
      expect(peopleToShow(others, followed, limit)).toEqual(shown)
    },
  )

  test('F44-AC17: Given a person on both sides (followed between the two reads), When the row is filled, Then they stand once, where the first list put them', () => {
    expect(
      peopleToShow(
        [{ handle: 'bob' }, { handle: 'carol' }],
        [{ handle: 'bob' }, { handle: 'dave' }],
        12,
      ),
    ).toEqual([{ handle: 'bob' }, { handle: 'carol' }, { handle: 'dave' }])
  })
})

test('F44-AC46, F50-AC308: Given a community, When it is drawn, Then its name leads to its page, as its reader is shown it', () => {
  const community = {
    handle: handleSchema.parse('kanagawapm'),
    name: '神奈川.pm 🐪',
  }
  const kept = new Map([[community.name, 'Kanagawa.pm 🐪']])
  const href = '/@kanagawapm'
  expect([
    toHomeCommunity(community),
    toHomeCommunity(community, { ...NO_WORDS, name: kept }),
  ]).toEqual([
    { handle: 'kanagawapm', name: { text: '神奈川.pm 🐪' }, href },
    {
      handle: 'kanagawapm',
      name: { text: 'Kanagawa.pm 🐪', original: '神奈川.pm 🐪' },
      href,
    },
  ])
})
