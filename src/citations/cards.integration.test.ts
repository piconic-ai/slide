import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { withoutBfMarks } from '../site/test-bf-marks'
import { citationCards, toCitationCard } from './cards'
import type { CitedDeck } from './store'

const deck: CitedDeck = {
  deckId: 'reply',
  handle: handleSchema.parse('reader'),
  authorName: 'みお',
  avatarUrl: '/avatars/2?v=g',
  slug: deckSlugSchema.parse('reply'),
  title: 'Reply',
  deploymentId: '11111111-1111-4111-8111-111111111111',
  coverPath: null,
  firstEventId: null,
  colours: 'matcha',
  at: 1_800_000_000,
}

test('F03-AC302, F24-AC56: Given a deck that two others cite, When its card is made, Then it is the slide that any other list has, with the day and the number', () => {
  const card = toCitationCard(deck, new Map([['reader/reply', 2]]))
  expect(card).toMatchObject({
    slide: {
      title: 'Reply',
      href: '/@reader/reply',
      author: { initial: 'み', avatarUrl: '/avatars/2?v=g' },
      under: { name: 'みお', href: '/@reader' },
      cover: { kind: 'deployment', id: deck.deploymentId },
      colours: 'matcha',
    },
    publishedAt: 1_800_000_000,
    citedBy: 2,
  })
})

test('Given no title and no name, When the card is made, Then it goes by its URL name and its author by their handle', () => {
  const { slide } = toCitationCard({ ...deck, title: null, authorName: null })
  expect(slide.title).toBe('reply')
  expect(slide.under?.name).toBe('@reader')
  expect(toCitationCard(deck).citedBy).toBe(0)
})

test('Given no cards, When the list is drawn, Then it is an empty list', async () => {
  expect(String(await citationCards([], 'ja', 'x'))).not.toContain('<li')
})

test('F03-AC302, F24-AC34: Given cards, When the list is drawn in each language, Then the author stands over each cover, and its title and the day in that language under it', async () => {
  const cards = [toCitationCard(deck)]
  const ja = withoutBfMarks(String(await citationCards(cards, 'ja', 'cites')))
  const en = withoutBfMarks(String(await citationCards(cards, 'en', 'cites')))

  const { children } = parseDocument(ja)
  const [card] = DomUtils.findAll(({ name }) => name === 'li', children)
  const links = DomUtils.findAll(({ name }) => name === 'a', card!.children)
  expect(links.map(({ attribs }) => [attribs.class, attribs.href])).toEqual([
    ['slide-by', '/@reader'],
    ['card-cover compact-slide slide', '/@reader/reply'],
    ['citation-title', '/@reader/reply'],
  ])
  expect(links.map((link) => DomUtils.textContent(link))).toEqual([
    'みお',
    'Reply',
    'Reply',
  ])
  expect(ja).toContain('aria-labelledby="cites"')
  expect(ja).toContain('datetime="2027-01-15T08:00:00.000Z"')
  expect(ja).toContain('2027年1月15日')
  expect(ja).not.toContain('card-cited')
  expect(en).toContain('Jan 15, 2027')
})
