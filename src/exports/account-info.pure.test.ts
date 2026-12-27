import { availability } from '../sticky-notes/availability'
import { expect, it } from 'vitest'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { accountInfo, type AccountInfoInput } from './account-info'

const input: AccountInfoInput = {
  origin: 'https://slide.example',
  exportedAt: 10,
  account: {
    handle: handleSchema.parse('reader'),
    email: null,
    createdAt: 1,
    termsAcceptedAt: null,
  },
  profile: null,
  following: [],
  followingCommunities: [],
  muted: [],
  blocked: [],
  managedCommunities: [],
  agents: [],
  slides: [],
  stickyNotes: [],
}

it('Given a reader without notes, When exported, Then version 3 contains an empty sticky note list', () => {
  expect(accountInfo(input)).toMatchObject({
    schemaVersion: 3,
    stickyNotes: [],
  })
})

it('F48-AC131: Given deck and external notes, When serialized, Then their URLs, optional page, memo, marker and creation time survive JSON', () => {
  const fields = {
    id: 'memo',
    look: { kind: 'closed' },
    note: '前半📝\n後半',
    page: null,
    color: 'green',
    marked: true,
    createdAt: 2,
  } as const
  const url = 'https://example.org/slides'
  const info = accountInfo({
    ...input,
    stickyNotes: [
      {
        ...fields,
        page: 3,
        deckId: 'deck',
        slide: {
          kind: 'readable',
          title: 'Talk',
          author: handleSchema.parse('author'),
          handle: handleSchema.parse('author'),
          slug: deckSlugSchema.parse('talk'),
        },
      },
      {
        ...fields,
        externalUrl: url,
        slide: {
          kind: 'readable',
          title: 'Talk',
          author: 'Speaker',
          path: '/talk',
        },
      },
    ],
  })
  const expected = {
    note: fields.note,
    marked: true,
    createdAt: '1970-01-01T00:00:02.000Z',
  }
  expect(JSON.parse(JSON.stringify(info)).stickyNotes).toEqual([
    { ...expected, url: 'https://slide.example/@author/talk', page: 3 },
    { ...expected, url, page: null },
  ])
})

it('F48-AC132: Given a blanked takedown snapshot, When exporting the account, Then the memo survives with a null URL', () => {
  const slide = availability(
    { title: '', authorHandle: '', slug: 'talk' },
    {
      hiddenAt: null,
      deletedAt: null,
      suspendedUser: null,
      handle: null,
      slug: null,
      deploymentId: null,
      title: null,
    },
  )
  expect(
    accountInfo({
      ...input,
      stickyNotes: [
        {
          id: 'memo',
          deckId: 'talk',
          page: 2,
          note: 'Saved',
          color: 'red',
          marked: false,
          createdAt: 2,
          look: { kind: 'closed' },
          slide,
        },
      ],
    }).stickyNotes,
  ).toEqual([
    {
      url: null,
      page: 2,
      note: 'Saved',
      marked: false,
      createdAt: '1970-01-01T00:00:02.000Z',
    },
  ])
})
