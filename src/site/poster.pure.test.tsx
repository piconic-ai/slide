/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { Poster } from '@/components/Poster'
import type { Poster as Gathered } from './home-posters'
import { coverSizes, type PosterPlace } from './poster-shape'

const poster: Gathered = {
  title: '<LT> ナイト #12',
  width: 7.43,
  href: '/link/meet.example/12',
  slides: [
    {
      title: 'はじめての登壇',
      href: '/@bob/first',
      cover: { kind: 'deployment', id: '0f8fad5b-d9cb-469f-a165-70867728950e' },
      colours: 'mikan',
    },
    {
      title: 'Elsewhere',
      href: '/view/slides.example/a',
      cover: { kind: 'external-talk', id: 7 },
      colours: 'grape',
    },
    { title: 'No picture', href: '/@bob/x', cover: null, colours: 'matcha' },
  ],
}
const drawn = (place: PosterPlace, slides = poster.slides) => {
  const { children } = parseDocument(
    String(<Poster poster={{ ...poster, slides }} place={place} />),
  )
  const all = (name: string) => DomUtils.getElementsByTagName(name, children)
  return { all, children }
}

test('F44-AC37: Given a gathering, When its poster is drawn, Then its name leads to its page and each cover to its slide, and nothing else is written on it', () => {
  const { all, children } = drawn('first')
  expect(all('a').map(({ attribs }) => attribs.href)).toEqual([
    poster.href,
    ...poster.slides.map(({ href }) => href),
  ])
  expect(DomUtils.textContent(all('h2'))).toBe(poster.title)
  // The titles under the covers are for the eye; a cover is read by its name.
  expect(
    all('a')
      .slice(1)
      .map(({ attribs }) => attribs['aria-label']),
  ).toEqual(poster.slides.map(({ title }) => title))
  expect(DomUtils.textContent(children)).toBe(
    [poster, ...poster.slides].map(({ title }) => title).join(''),
  )
})

test.each(['first', 'half', 'slide'] as const)(
  'F44-AC52: Given covers, When they are drawn as %s, Then each small one is read in the width it is shown at, and a slide without one has no image',
  (place) => {
    const images = drawn(place).all('img')
    expect(images.map(({ attribs }) => attribs.src)).toEqual([
      '/covers/small/480/0f8fad5b-d9cb-469f-a165-70867728950e.webp',
      '/covers/small/480/external-talk/7',
    ])
    for (const { attribs } of images) {
      expect(attribs.srcset).toMatch(/ 480w, \S+ 960w$/)
      expect(attribs.sizes).toBe(coverSizes(3, place))
    }
  },
)

test.each([
  [3, 'first', 3],
  [9, 'first', 6],
  [58, 'first', 10],
  [3, 'half', 0],
  [8, 'slide', 0],
] as const)(
  'F44-AC49: Given %i covers as %s, When they are drawn, Then the first %i are read at once, and each other as it comes near',
  (slides, place, atOnce) => {
    const [slide] = poster.slides
    expect(
      drawn(place, Array(slides).fill(slide))
        .all('img')
        .map(({ attribs }) => attribs.loading),
    ).toEqual([
      ...Array(atOnce).fill(undefined),
      ...Array(slides - atOnce).fill('lazy'),
    ])
  },
)

test('F44-AC53: Given a poster of 58 covers, which no screen shows large, When it is drawn, Then only the small ones can be read', () => {
  const [slide] = poster.slides
  const { all } = drawn('first', Array(58).fill(slide))
  const images = all('img')
  expect(images).toHaveLength(58)
  for (const { attribs } of images) {
    expect(attribs.src).toMatch(/^\/covers\/small\/480\//)
    expect(attribs.srcset ?? attribs.sizes).toBeUndefined()
  }
})

test('F44-AC41, F44-AC47: Given a poster, When it is drawn, Then the width of its name and the colours of its slides come without a style of their own, which the page forbids', () => {
  const { all, children } = drawn('first')
  expect(all('h2')[0]?.attribs).toMatchObject({
    'data-ones': '7',
    'data-tenths': '4',
    'data-hundredths': '3',
  })
  expect(
    all('a')
      .slice(1)
      .map(({ attribs }) => attribs['data-colours']),
  ).toEqual(['mikan', 'grape', 'matcha'])
  expect(DomUtils.findAll((e) => 'style' in e.attribs, children)).toEqual([])
})
