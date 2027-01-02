import { expect, test } from 'vitest'
import { deckMoreQuery } from './home-more'
import {
  firstSlides,
  HOME_SLIDES_STEP,
  receiveSlides,
  type HomeSlide,
} from './home-slides'

/** A slide of the second `at`; the later, the newer. */
const slide = (at: number): HomeSlide => ({
  name: `Slide ${at}`,
  href: `/@bob/s${at}`,
  speaker: 'Bob',
  event: null,
  author: { initial: 'B', avatarUrl: null },
  authorName: 'Bob',
  authorHref: '/@bob',
  handle: 'bob',
  slug: `s${at}`,
  publishedAt: new Date(at * 1000).toISOString(),
  cover: null,
  ownCover: false,
  colours: 'mikan',
  previewPages: [],
})
const after = (at: number) =>
  deckMoreQuery({ at, handle: 'bob', slug: `s${at}` }, HOME_SLIDES_STEP)
const nowhere = () => false

test('F44-AC13: Given first slides of which a narrower screen hides some, When "show more" asks for the rest, Then a hundred are added at most, the hidden ones among them', () => {
  const first = [5, 4, 3, 2, 1].map(slide)
  const { next } = firstSlides(first, true)
  // One more than is shown is asked for, to learn whether the list goes on.
  const shown = Number(new URLSearchParams(next!).get('limit')) - 1
  expect(first.length + shown).toBe(100)
})

test('F44-AC42: Given the first slides of the page, When more stand after them, Then the list goes on from the last, and else it ends', () => {
  expect(firstSlides([slide(9), slide(8)], true)).toEqual({
    added: [],
    next: after(8),
  })
  expect(firstSlides([slide(9)], false).next).toBeNull()
  expect(firstSlides([], true).next).toBeNull()
})

test('F44-AC43: Given an answer with slides that stand on the page, When it comes, Then they are left out, and the list goes on after the last that came', () => {
  const came = Array.from({ length: HOME_SLIDES_STEP + 1 }, (_, n) =>
    slide(500 - n),
  )
  const last = 500 - (HOME_SLIDES_STEP - 1)
  const list = receiveSlides(
    firstSlides([slide(501)], true),
    after(501),
    came,
    (href) => href === '/@bob/s500' || href === `/@bob/s${last}`,
  )
  expect(list.added).toHaveLength(1)
  expect(list.added[0]?.slides).toEqual(came.slice(1, HOME_SLIDES_STEP - 1))
  // One more came than is shown: there is more, after the last of these.
  expect(list.next).toBe(after(last))
})

test('F44-AC43: Given an answer whose slides all stand on the page, When it comes, Then it adds nothing and still says where the list goes on', () => {
  const came = Array.from({ length: HOME_SLIDES_STEP + 1 }, (_, n) =>
    slide(500 - n),
  )
  const list = receiveSlides(
    firstSlides([slide(501)], true),
    after(501),
    came,
    () => true,
  )
  expect(list.added.flatMap(({ slides }) => slides)).toEqual([])
  expect(list.next).toBe(after(500 - (HOME_SLIDES_STEP - 1)))
})

test('F44-AC43: Given a kept answer, When the fresh one to the same request follows, Then it takes its place, and the ones of other requests stay', () => {
  const first = receiveSlides(
    firstSlides([slide(9)], true),
    after(9),
    [slide(8)],
    nowhere,
  )
  const second = receiveSlides(first, after(8), [slide(7), slide(6)], nowhere)
  const again = receiveSlides(second, after(8), [slide(7)], nowhere)
  expect(again.added.flatMap(({ slides }) => slides)).toEqual([
    slide(8),
    slide(7),
  ])
  expect(again.next).toBeNull()
})
