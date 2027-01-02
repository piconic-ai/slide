import { expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { coloursOf } from '../decks/slide-colours'
import { handleSchema } from '../share/handle'
import { listedDeck, listedTalk, presentedDeck } from './listed-slide'

const deck = {
  deckId: 'd1',
  handle: handleSchema.parse('mio'),
  slug: deckSlugSchema.parse('vinyl'),
  title: 'レコードの針音',
  colours: null,
  authorName: 'みお',
}
const hosted = { ...deck, deploymentId: 'v1', coverPath: null }

test('F45-AC53: Given a slide of here, When a list shows it, Then it has its cover, its first pages and who spoke, whose name leads to their page', () => {
  expect(listedDeck(hosted)).toEqual({
    title: 'レコードの針音',
    href: '/@mio/vinyl',
    speaker: 'みお',
    event: null,
    cover: { kind: 'deployment', id: 'v1' },
    colours: coloursOf('d1'),
    under: { name: 'みお', href: '/@mio' },
    ownCover: false,
    previewPages: ['/covers/v1/1.jpg', '/covers/v1/2.jpg', '/covers/v1/3.jpg'],
  })
})

test.each([
  ['no name', { authorName: null }, { under: { name: '@mio', href: '/@mio' } }],
  [
    'an empty name',
    { authorName: '' },
    { under: { name: '@mio', href: '/@mio' } },
  ],
  ['no title', { title: null }, { title: 'vinyl' }],
  ['a cover of its own', { coverPath: 'og.png' }, { ownCover: true }],
  ['colours of its own', { colours: 'mikan' }, { colours: 'mikan' }],
] as const)(
  'F45-AC53, F52-AC3: Given a slide with %s, When a list shows it, Then what stands for it is there',
  (_, over, shown) => {
    expect(listedDeck({ ...hosted, ...over })).toMatchObject(shown)
  },
)

test('F45-AC53, F52-AC4: Given a slide its author keeps on another site, When a list shows it, Then it has its title alone, no pages to look at, and the colours any list gives it', () => {
  const externalUrl = 'https://slides.example/talk'
  const slide = listedDeck({
    ...deck,
    deploymentId: null,
    coverPath: null,
    externalUrl,
  })
  expect(slide).toMatchObject({
    href: '/@mio/slides.example/talk',
    cover: null,
    previewPages: [],
  })
  const listed = listedTalk({
    id: 7,
    title: 'x',
    url: externalUrl,
    presenter: '',
  })
  expect(slide.colours).toBe(listed.colours)
})

test.each([
  ['somebody', 'いずみ', { name: 'いずみ', href: null }],
  ['nobody', '', null],
])(
  'F45-AC53, F46-AC61: Given a slide a community listed that names %s, When a list shows it, Then the name leads nowhere, and is left out when there is none',
  (_, presenter, under) => {
    expect(
      listedTalk({
        id: 7,
        title: '俳句',
        url: 'https://slides.example/haiku',
        presenter,
      }),
    ).toMatchObject({
      title: '俳句',
      href: '/view/slides.example/haiku',
      cover: { kind: 'external-talk', id: 7 },
      under,
      ownCover: false,
      previewPages: [],
    })
  },
)

test.each([true, false])(
  'F21-AC74, F53-AC21: Given a slide on the page of its author, When it was presented at a gathering, its first: %s, Then that is named under it, and nothing is otherwise, and its cover carries the first alone',
  (isFirst) => {
    const at = {
      url: 'https://connpass.com/event/12/',
      name: 'しもきた LT ナイト #12',
      isFirst,
    }
    expect(presentedDeck(hosted, at)).toEqual({
      ...listedDeck(hosted),
      event: isFirst ? at.name : '',
      under: { name: at.name, href: '/link/connpass.com/event/12' },
    })
    expect(presentedDeck(hosted, undefined).under).toBeNull()
  },
)

test('F53-AC21: Given an author with a name of their own, one without, and a talk from elsewhere by nobody known, When a list has their slides, Then each speaker is named as the page of the slide names them', () => {
  expect(listedDeck(hosted).speaker).toBe('みお')
  expect(listedDeck({ ...hosted, authorName: null }).speaker).toBe('@mio')
  expect(listedDeck({ ...hosted, authorName: '' }).speaker).toBe('@mio')
  expect(
    listedTalk({
      id: 7,
      title: '俳句',
      url: 'https://slides.example/haiku',
      presenter: '',
    }).speaker,
  ).toBeNull()
})
