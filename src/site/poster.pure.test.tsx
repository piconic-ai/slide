/** @jsxImportSource hono/jsx */
import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { Poster } from '@/components/Poster'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { posterOf, type Poster as Gathered } from './home-posters'
import { coverSizes, type PosterPlace } from './poster-shape'

const poster: Gathered = {
  title: '<LT> ナイト #12',
  href: '/link/meet.example/12',
  slides: [
    {
      title: 'はじめての登壇',
      speaker: 'Bob',
      event: null,
      href: '/@bob/first',
      cover: { kind: 'deployment', id: '0f8fad5b-d9cb-469f-a165-70867728950e' },
      ownCover: true,
      colours: 'mikan',
    },
    {
      title: 'Elsewhere',
      speaker: null,
      event: null,
      href: '/view/slides.example/a',
      cover: { kind: 'external-talk', id: 7 },
      ownCover: false,
      colours: 'grape',
    },
    {
      speaker: '@bob',
      event: null,
      title: 'No picture',
      href: '/@bob/x',
      cover: null,
      ownCover: false,
      colours: 'matcha',
    },
  ],
}
const drawn = (place: PosterPlace, slides = poster.slides) => {
  const { children } = parseDocument(
    String(<Poster poster={{ ...poster, slides }} place={place} />),
  )
  const all = (name: string) => DomUtils.getElementsByTagName(name, children)
  return { all, children }
}

test('F44-AC62: Given a gathering, When its poster is drawn, Then its name leads to its page and each cover to its slide, and nothing else is written on it', () => {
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

test("F50-AC249: Given a cover that is the author's own picture and one that is not, When the poster is drawn, Then only the first says so", () => {
  const own = drawn('first')
    .all('img')
    .map(({ attribs }) => attribs['data-own'])
  expect(own).toEqual(['', undefined])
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
  [3, 'first', 2],
  [58, 'first', 2],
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

test('F03-AC301: Given slides of somebody with a picture, of a name from elsewhere and of nobody, When the poster is drawn, Then the first two have a face and a name on the cover, which are not read out, and the title alone names the link', () => {
  const faces = drawn('first', [
    {
      ...poster.slides[0]!,
      speaker: 'みお',
      author: { initial: 'み', avatarUrl: '/a?v=u1' },
    },
    {
      ...poster.slides[1]!,
      speaker: 'nagi',
      author: { initial: 'N', avatarUrl: null },
    },
    { ...poster.slides[2]!, speaker: null, author: undefined },
  ])
    .all('a')
    .slice(1)
    .map((link) => {
      const face = DomUtils.findOne(
        ({ attribs }) => attribs.class === 'cover-author',
        link.children,
      )
      const [picture] = DomUtils.getElementsByTagName('img', face ?? [])
      const name = DomUtils.findOne(
        ({ attribs }) => attribs.class === 'cover-name',
        link.children,
      )
      return {
        label: link.attribs['aria-label'],
        name: name && [name.attribs['aria-hidden'], DomUtils.textContent(name)],
        face: face && [
          face.attribs['aria-hidden'],
          face.attribs['data-initial'],
        ],
        picture: picture?.attribs,
      }
    })
  const title = (n: number) => ({ label: poster.slides[n]!.title })
  expect(faces).toMatchObject([
    {
      ...title(0),
      name: ['true', 'みお'],
      face: ['true', 'み'],
      picture: {
        src: '/a?v=u1',
        srcset: '/a?v=u1&s=96 96w, /a?v=u1 256w',
        sizes: '(max-width: 760px) 52px, 32px',
        alt: '',
        loading: 'lazy',
      },
    },
    {
      ...title(1),
      name: ['true', 'nagi'],
      face: ['true', 'N'],
      picture: undefined,
    },
    { ...title(2), name: null, face: null, picture: undefined },
  ])
})

test('F44-AC41, F44-AC59: Given a poster, When it is drawn, Then the width of its name and the colours of its slides come without a style of their own, which the page forbids', () => {
  const { all, children } = drawn('first')
  expect(all('h2')[0]?.attribs).toMatchObject({
    'data-ones': '7',
    'data-tenths': '1',
    'data-hundredths': '6',
  })
  expect(
    all('a')
      .slice(1)
      .map(({ attribs }) => attribs['data-colours']),
  ).toEqual(['mikan', 'grape', 'matcha'])
  expect(DomUtils.findAll((e) => 'style' in e.attribs, children)).toEqual([])
})

test.each([
  // Presented there first of all, first at another event, and at none.
  [12, 12, 'ナイト #12'],
  [12, 11, ''],
  [null, null, undefined],
])(
  'F53-AC21: Given a gathering at the event %s and a slide whose page names the event %s, When the poster is drawn, Then each cover carries who spoke, and of the event all that the list knows: %j',
  (id, firstEventId, event) => {
    const { slides } = posterOf({
      title: poster.title,
      href: poster.href,
      event: { id, name: 'ナイト #12' },
      decks: [
        {
          deckId: 'deck',
          handle: handleSchema.parse('mio'),
          authorName: 'みお',
          firstEventId,
          slug: deckSlugSchema.parse('haiku'),
          title: '俳句',
          colours: null,
          deploymentId: 'version',
          coverPath: null,
        },
      ],
      talks: ['Nagi', ''].map((presenter, id) => ({
        id,
        presenter,
        title: '短歌',
        url: `https://slides.example/${id}`,
      })),
    })
    const covers = drawn('first', slides).all('a').slice(1)
    expect(
      covers.map(({ attribs }) => [
        attribs['data-speaker'],
        attribs['data-event'],
      ]),
    ).toEqual([
      ['みお', event],
      // What a community lists from another site has no other event.
      ['Nagi', 'ナイト #12'],
      [undefined, 'ナイト #12'],
    ])
  },
)
