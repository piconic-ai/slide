import { expect, test } from 'vitest'
import { uniqueRelatedDocuments } from './external-document-related'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'

test('given linked aliases and repeated external spellings, the source is excluded and only visible documents remain once', () => {
  const deck = (slug: string) => ({
    deckId: slug,
    slug: deckSlugSchema.parse(slug),
    handle: handleSchema.parse('speaker'),
    authorName: null,
    colours: null,
    deploymentId: slug,
    title: slug,
    coverPath: null,
    avatarUrl: '/avatars/speaker?v=g',
  })
  const current = deck('current')
  const peer = deck('peer')
  const sourceKey = 'https://talks.example/current'
  const external = {
    id: 4,
    url: 'https://talks.example/other',
    title: 'Other',
    presenter: 'Speaker',
    linkedDeckId: null,
  }
  const result = uniqueRelatedDocuments({
    publicOrigin: 'https://slide.example',
    sourceKey,
    native: [current, peer],
    linked: new Map([
      ['source-id', current],
      ['peer-id', peer],
    ]),
    rowsShown: [
      {
        id: 1,
        url: sourceKey,
        title: '',
        presenter: 'Speaker',
        linkedDeckId: 'source-id',
      },
      {
        id: 2,
        url: 'https://talks.example/peer',
        title: '',
        presenter: 'Speaker',
        linkedDeckId: 'peer-id',
      },
      {
        id: 3,
        url: 'https://talks.example/peer',
        title: '',
        presenter: 'Speaker',
        linkedDeckId: null,
      },
      {
        id: 7,
        url: 'https://slide.example/@speaker/peer/2',
        title: '',
        presenter: 'Speaker',
        linkedDeckId: null,
      },
      {
        id: 8,
        url: 'https://slide.example/@speaker/peer?edition=2',
        title: '',
        presenter: 'Speaker',
        linkedDeckId: null,
      },
      external,
      { ...external, id: 5, url: external.url + '?utm_source=meeting' },
      {
        id: 6,
        url: 'https://talks.example/removed',
        title: '',
        presenter: 'Speaker',
        linkedDeckId: 'unavailable',
      },
    ],
  })
  expect(result).toEqual({ decks: [peer], external: [external] })
})
