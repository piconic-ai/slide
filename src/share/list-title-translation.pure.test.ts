import { expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { maxBodyBytes } from '../translations/receive-caps'
import { handleSchema } from './handle'
import {
  allowedCommunityTitles,
  communityTitleCandidates,
  listTitleBatches,
  listTitleRequest,
  listTitleResponse,
  markViewerCards,
  timelineTitleIds,
  viewerCardSources,
} from './list-title-translation'

const caps = { maxSentences: 2, maxSentenceChars: 4, maxTotalChars: 6 }
const item = { handle: 'alice', slug: 'intro', title: '入門' }
const deck = { ...item, deploymentId: 'live' }

test('F50-AC156: Given a repeated deployment ID and a null title, When collecting candidates, Then the ID appears once and the null title is skipped', () => {
  const cards = Array.from({ length: 22 }, (_, i) => ({
    ...deck,
    slug: 'talk' + i,
    title: 'talk',
    deploymentId: String(i),
  }))
  const candidates = communityTitleCandidates(
    [...cards, cards[0], { ...deck, slug: 'talk', title: null }],
    'ja',
    caps,
  )
  expect([...candidates.keys()]).toEqual(cards.map((card) => card.deploymentId))
})

test.each([true, false])(
  'F50-AC156, F50-AC157, F50-AC161: Given hold=%s and distinct cards in four sections, When marking allowed titles, Then each card stays in its section without its source',
  (hold) => {
    const card = (slug: string) => ({
      name: slug,
      href: '/@alice/' + slug,
      handle: 'alice',
      authorHref: '/@alice',
      publishedAt: 1,
      coverUrl: null,
      citedBy: 0,
    })
    const sourced = (slug: string) => ({
      ...card(slug),
      source: {
        handle: handleSchema.parse('alice'),
        slug: deckSlugSchema.parse(slug),
        title: slug,
        deploymentId: 'id-' + slug,
        coverPath: null,
        at: 1,
      },
    })
    const cards = {
      cites: { shown: [sourced('out')], more: 2 },
      citedBy: { shown: [sourced('in')], more: 1 },
    }
    const talks = {
      event: null,
      sameEvent: [sourced('here')],
      sameCommunity: [sourced('near')],
    }
    const sources = viewerCardSources(cards, talks)
    expect(sources.map((source) => source.slug)).toEqual([
      'out',
      'in',
      'here',
      'near',
    ])
    const out = { handle: 'alice', slug: 'out', title: 'out' }
    const near = { handle: 'alice', slug: 'near', title: 'near' }
    const titles = new Map([
      ['id-out', out],
      ['id-near', near],
    ])
    expect(markViewerCards(cards, talks, { caps, titles }, hold)).toStrictEqual(
      {
        notice: hold ? 'cites' : null,
        citations: {
          cites: {
            shown: [{ ...card('out'), translation: { ...out, hold } }],
            more: 2,
          },
          citedBy: {
            shown: [{ ...card('in'), translation: undefined }],
            more: 1,
          },
        },
        talks: {
          event: null,
          sameEvent: [{ ...card('here'), translation: undefined }],
          sameCommunity: [{ ...card('near'), translation: { ...near, hold } }],
        },
      },
    )
  },
)

test.each(['cites', 'cited-by', 'same-event', 'same-community'])(
  'F50-AC161: Given %s is the first nonempty list and only the last card is allowed, When held, Then the first list reserves the notice',
  (first) => {
    const card = {
      name: '入門',
      href: '/@alice/intro',
      handle: 'alice',
      authorHref: '/@alice',
      publishedAt: 1,
      coverUrl: null,
      citedBy: 0,
      source: {
        ...deck,
        handle: handleSchema.parse('alice'),
        slug: deckSlugSchema.parse('intro'),
        coverPath: null,
        at: 1,
      },
    }
    const section = (name: string) =>
      first === name
        ? [{ ...card, source: { ...card.source, deploymentId: 'other' } }]
        : []
    const cards = {
      cites: { shown: section('cites'), more: 0 },
      citedBy: { shown: section('cited-by'), more: 0 },
    }
    const talks = {
      event: null,
      sameEvent: section('same-event'),
      sameCommunity: [card],
    }
    const titles = new Map([['live', item]])
    expect(markViewerCards(cards, talks, { caps, titles }, true).notice).toBe(
      first,
    )
    expect(markViewerCards(cards, talks, undefined, true).notice).toBeNull()
  },
)

test('F50-AC154: Given repeated citation pairs and ineligible counterparts, When selecting for English, Then only the permitted counterpart title is used', () => {
  const pair = { ...deck, ownTitle: '本人', ownSlug: 'mine' }
  const candidates = communityTitleCandidates(
    [
      pair,
      { ...pair, ownTitle: '別の題' },
      { ...pair, deploymentId: null },
      { ...pair, deploymentId: 'missing', title: null },
      { ...pair, deploymentId: 'same', title: 'Talk' },
      { ...pair, deploymentId: 'denied', handle: 'bob' },
    ],
    'en',
    caps,
  )
  expect([...candidates.keys()]).toEqual(['live', 'denied'])
  const allowed = new Map([
    ['live', true],
    ['denied', false],
  ])
  expect(allowedCommunityTitles(candidates, allowed, caps)?.titles).toEqual(
    new Map([['live', item]]),
  )
})

test('F50-AC152: Given mixed scripts and invalid titles, When collecting timeline JSON candidates, Then only real titles within all limits qualify regardless of language', () => {
  const cards = ['Talk', '入門', 'Ж😀', null, '  ', 'abcde', '入\uFB2C😀'].map(
    (title, i) => ({ ...deck, deploymentId: String(i), title }),
  )
  expect(
    timelineTitleIds(
      [
        ...cards,
        { ...deck, deploymentId: null },
        { ...deck, slug: 'a'.repeat(64), handle: 'a'.repeat(39) },
      ],
      caps,
    ),
  ).toEqual(['0', '1', '2'])
})

test('F50-AC152: Given repeated IDs and 201 eligible versions, When collecting timeline JSON candidates, Then the first 200 distinct IDs are kept', () => {
  const cards = Array.from({ length: 201 }, (_, i) => ({
    ...deck,
    deploymentId: String(i),
  }))
  const repeated = cards.flatMap((card) => [card, card])
  expect(timelineTitleIds(repeated, caps)).toEqual(
    cards.slice(0, 200).map((card) => card.deploymentId),
  )
})

test('F50-AC134: Given a real title equal to the slug, When selected, Then the title is sent', () => {
  const same = { ...deck, slug: 'talk', title: 'talk' }
  expect(listTitleRequest(same, 'ja', caps)).toEqual({
    ...item,
    slug: 'talk',
    title: 'talk',
  })
})

test.each([
  { deploymentId: null },
  { title: '' },
  { title: ' \n' },
  { title: 'Talk' },
  { title: 'Ж😀' },
  { title: '入😀😀😀😀' },
  { title: '入e\u0301😀😀' },
  { title: '入\uFB2C😀' },
  { slug: 'a'.repeat(64), handle: 'a'.repeat(39) },
])(
  'F50-AC135: Given %j, When selecting for English, Then the card is excluded',
  (change) => {
    expect(listTitleRequest({ ...deck, ...change }, 'en', caps)).toBeNull()
  },
)

test('F50-AC135: Given a missing title, When selecting for Japanese, Then the English slug is not sent', () => {
  expect(listTitleRequest({ ...deck, title: null }, 'ja', caps)).toBeNull()
})

test('F50-AC135: Given disabled translation or Japanese text, When selecting for Japanese, Then neither is held', () => {
  expect(listTitleRequest(deck, 'en', null)).toBeNull()
  expect(listTitleRequest(deck, 'ja', caps)).toBeNull()
})

test('F50-AC134: Given combining marks and emoji at the limit, When selected, Then the raw title survives', () => {
  const title = '入e\u0301😀'
  expect(listTitleRequest({ ...deck, title }, 'en', caps)).toEqual({
    ...item,
    title,
  })
})

test('F50-AC142: Given mixed authors and an external card, When selecting titles, Then only permitted hosted cards qualify', () => {
  const bob = { ...item, handle: 'bob' }
  const cards = [
    { ...deck, allowed: true },
    { ...deck, handle: 'carol', deploymentId: 'stopped', allowed: false },
    { ...deck, handle: 'dave', deploymentId: null, allowed: true },
    { ...bob, deploymentId: 'other', allowed: true },
  ]
  expect(cards.map((card) => listTitleRequest(card, 'en', caps))).toEqual([
    item,
    null,
    null,
    bob,
  ])
})

test('F50-AC144: Given excluded cards and 201 candidates, When collecting IDs, Then only the first 200 candidates qualify', () => {
  const cards = Array.from({ length: 201 }, (_, i) => ({
    ...deck,
    deploymentId: String(i),
  }))
  const candidates = communityTitleCandidates(
    [
      { ...deck, deploymentId: null },
      { ...deck, title: null },
      { ...deck, title: 'Talk' },
      { ...deck, title: 'Ж😀' },
      { ...deck, title: '長すぎる題' },
      cards[0],
      ...cards,
    ],
    'en',
    caps,
  )
  expect([...candidates.keys()]).toEqual(
    cards.slice(0, 200).map((card) => card.deploymentId),
  )
})

test('F50-AC142: Given two candidates with the same slug and one opted-out author, When permissions are applied, Then only the other author’s card is marked', () => {
  const stopped = { ...deck, handle: 'bob', deploymentId: 'stopped' }
  const candidates = communityTitleCandidates([stopped, deck], 'en', caps)
  expect([...candidates.keys()]).toEqual(['stopped', 'live'])
  const eligibility = new Map([
    ['live', true],
    ['stopped', false],
  ])
  const translation = allowedCommunityTitles(candidates, eligibility, caps)
  expect(translation?.titles.get(stopped.deploymentId)).toBeUndefined()
  expect(translation?.titles.get(deck.deploymentId)).toEqual(item)
})

test('F50-AC142: Given denied and missing versions, When applying permissions, Then only explicit grants are marked', () => {
  const candidates = new Map([
    ['live', item],
    ['denied', { ...item, handle: 'bob' }],
    ['missing', { ...item, handle: 'carol' }],
  ])
  const eligibility = new Map([
    ['live', true],
    ['denied', false],
  ])
  expect(allowedCommunityTitles(candidates, eligibility, caps)).toEqual({
    caps,
    titles: new Map([['live', item]]),
  })
  expect(allowedCommunityTitles(candidates, new Map(), caps)).toBeUndefined()
})

test('F50-AC146: Given nearby titles by different authors, When batching, Then authors share the same request up to the limit', () => {
  const bob = { ...item, handle: 'bob' }
  const carol = { ...item, handle: 'carol' }
  const nearby = [carol, bob, item].map((item, i) => ({
    item,
    distance: 2 - i,
  }))
  expect(listTitleBatches(nearby, 'en', caps)).toEqual([[item, bob], [carol]])
})

test('F50-AC136: Given no cards, When batching, Then no request is made', () => {
  expect(listTitleBatches([], 'en', caps)).toEqual([])
  expect(listTitleResponse([], null)).toEqual([])
})

test('F50-AC136: Given duplicates and a visible card, When batching, Then the nearest go first and duplicates count separately', () => {
  const visible = { ...item, slug: 'next', title: '次' }
  const near = { ...item, slug: 'near' }
  const nearby = [
    { item, distance: 9 },
    { item: visible, distance: 0 },
    { item: near, distance: 3 },
    { item, distance: 9 },
  ]
  const limits = { ...caps, maxTotalChars: 20 }
  expect(listTitleBatches(nearby, 'en', limits)).toEqual([
    [visible, near],
    [item, item],
  ])
})

test('F50-AC136: Given 41 nearby titles within the text limits, When batching, Then 40 go first and one follows', () => {
  const nearby = Array.from({ length: 41 }, () => ({ item, distance: 0 }))
  const limits = { ...caps, maxSentences: 200, maxTotalChars: 10000 }
  const batches = listTitleBatches(nearby, 'en', limits)
  expect(batches.map((batch) => batch.length)).toEqual([40, 1])
})

test('F50-AC136: Given a total exactly at the limit, When batching, Then both titles fit', () => {
  const long = { ...item, title: '次😀😀😀' }
  const nearby = [item, long].map((item) => ({ item, distance: 0 }))
  expect(listTitleBatches(nearby, 'en', caps)).toEqual([[item, long]])
})

test.each(['入e\u0301😀', '入\uFB2C'])(
  'F50-AC136: Given %j exceeding the raw or NFC total with its neighbor, When batching, Then the second title moves to the next request',
  (title) => {
    const first = { ...item, title }
    const next = { ...item, title: '次😀😀' }
    const nearby = [first, next].map((item) => ({ item, distance: 0 }))
    expect(listTitleBatches(nearby, 'en', caps)).toEqual([[first], [next]])
  },
)

test('F50-AC136: Given a full UTF-8 body, When one byte is added, Then the last title moves to the next request', () => {
  const body = JSON.stringify({ target: 'en', items: [item, item] })
  const spare = maxBodyBytes(caps) - new TextEncoder().encode(body).length
  const exact = { ...item, slug: item.slug + 'a'.repeat(spare) }
  const over = { ...exact, slug: exact.slug + 'a' }
  const batches = (last: typeof item) =>
    listTitleBatches(
      [item, last].map((item) => ({ item, distance: 0 })),
      'en',
      caps,
    )
  expect(batches(exact)).toEqual([[item, exact]])
  expect(batches(over)).toEqual([[item], [over]])
})

const success = { translated: true, texts: ['Intro'] }
const next = { ...item, title: '次' }

test.each([
  null,
  {},
  { results: [success] },
  { results: [success, success, success] },
])(
  'F50-AC139: Given two titles, When %j arrives, Then both stay original',
  (body) => {
    expect(listTitleResponse([item, next], body)).toEqual(['入門', '次'])
  },
)

test.each([
  null,
  { translated: false, texts: ['ignored'] },
  { translated: true },
  { translated: true, texts: [] },
  { translated: true, texts: [42] },
  { translated: true, texts: [''] },
  { translated: true, texts: [' \n'] },
  { translated: true, texts: ['A', 'B'] },
])(
  'F50-AC137 F50-AC139: Given duplicate titles, When the middle result is %j, Then only that position stays original',
  (middle) => {
    const results = [success, middle, { translated: true, texts: ['<Next>'] }]
    expect(listTitleResponse([item, item, next], { results })).toEqual([
      'Intro',
      '入門',
      '<Next>',
    ])
  },
)
