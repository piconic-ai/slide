import { expect, test } from 'vitest'
import { type NamePart, planNames, withKnown, withoutParts } from './name-plan'

const NOW = 100_000
const part = (
  name: string,
  translated: string | null,
  secondsAgo: number | null,
  isCurrent = true,
): NamePart => ({
  name,
  translated,
  isCurrent,
  askedAt: secondsAgo === null ? null : NOW - secondsAgo,
})
const event = 'しもきた LT ナイト #12'
const community = 'しもきた LT ナイト'

test.each([
  ['is written', part(community, 'Shimokita LT Night', 10), [], [event]],
  ['was never asked for', part(community, null, null), [community], [event]],
  [
    'was asked for in vain an hour ago',
    part(community, null, 3600),
    [community],
    [event],
  ],
  ['was asked for within the hour', part(community, null, 3599), [], []],
])(
  'F50-AC306: Given an event whose community %s, When the names of a page are planned, Then %j comes first and then %j',
  (_, found, communities, names) => {
    const plan = planNames([event], [found], NOW, 20)
    expect(plan).toMatchObject({ communities, names })
    expect(plan.known.get(community)).toBe(found.translated ?? undefined)
  },
)

test('F50-AC306: Given a community that an earlier instruction has written, When the names of a page are planned, Then it is written anew first, and until it may be asked for, an event has it as it is', () => {
  const plan = (secondsAgo: number) =>
    planNames(
      [event],
      [part(community, 'Shimokita', secondsAgo, false)],
      NOW,
      20,
    )
  expect(plan(3600)).toMatchObject({ communities: [community], names: [event] })
  expect(plan(3600).known.size).toBe(0)
  expect(plan(3599)).toMatchObject({ communities: [], names: [event] })
  expect(plan(3599).known.get(community)).toBe('Shimokita')
})

test('F50-AC306: Given a community in Latin letters, and one that the page shows itself, When its names are planned, Then the first is not asked for, and the second once, before the event', () => {
  const plan = planNames(
    [event, 'Workers の会', community],
    [part('Workers', null, null), part(community, null, null)],
    NOW,
    20,
  )
  expect(plan.communities).toEqual([community])
  expect(plan.names).toEqual([event, 'Workers の会'])
  expect(plan.waited).toEqual([])
})

test('F50-AC307: Given more names than can be written after one page, When they are planned, Then 20 are, the communities among them, and the rest are left to the next page', () => {
  const names = Array.from({ length: 30 }, (_, n) => `夜の会 #${n + 1}`)
  const plan = planNames(names, [part('夜の会', null, null)], NOW, 20)
  expect(plan.communities).toEqual(['夜の会'])
  expect(plan.names).toEqual(names.slice(0, 19))
  const many = Array.from({ length: 25 }, (_, n) => part(`会 ${n}`, null, null))
  const full = planNames(names, many, NOW, 20)
  expect([full.communities.length, full.names.length]).toEqual([20, 0])
  expect(full.waited).toEqual(many.slice(20).map(({ name }) => name))
  const none = planNames(names, [], NOW, 0)
  expect([none.communities, none.names]).toEqual([[], []])
})

test('F50-AC306: Given names of which one has another in it, When those with a part are left out, Then the part itself stays', () => {
  expect(withoutParts([event, community, '函館'], [community])).toEqual([
    community,
    '函館',
  ])
  expect(withoutParts([event], [])).toEqual([event])
})

test.each([
  [event, 'Shimokita LT Night #12'],
  ['第3回しもきた LT ナイト春の陣', '第3回Shimokita LT Night春の陣'],
  // What would run together is set apart.
  ['関数型まつり2026 前夜祭', 'Kansuugata Matsuri 2026 前夜祭'],
  ['HTMLしもきたLT', 'HTML Shimokita LT'],
  ['しもきたとしもきた', 'ShimokitaとShimokita'],
  ['函館の会', '函館の会'],
])(
  'F50-AC306: Given %s and communities that are written, When they are put into it, Then it is %s',
  (name, expected) => {
    const known = new Map([
      ['しもきた', 'Shimokita'],
      [community, 'Shimokita LT Night'],
      ['関数型まつり', 'Kansuugata Matsuri'],
    ])
    expect(withKnown(name, known)).toBe(expected)
  },
)
