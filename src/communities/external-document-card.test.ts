import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  TEST_ORIGIN,
  seedDeck,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { externalDocumentPath } from './external-document'
import { addExternalTalk } from './external-talk-store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const meetingUrl = 'https://group.connpass.com/event/42/'
const source = 'https://slides.example/one'

beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await signIn(env)
  await seedCommunity(db, {
    id: 77,
    handle: 'readers',
    name: 'Readers',
    links: ['https://group.connpass.com/'],
  })
})
afterAll(() => platform.dispose())

async function listDocument(url: string) {
  const result = await addExternalTalk(db, {
    communityId: 77,
    addedBy: OWNER_ID,
    now: 100,
    meetingUrl,
    url,
    title: 'Talk',
    presenter: '',
    playerUrl: null,
  })
  expect(result.kind).toBe('added')
}

async function relatedLinks(path: string) {
  const response = await server.fetch(new Request(TEST_ORIGIN + path), env)
  expect(response.status).toBe(200)
  const section =
    /<section class="related-links"[^>]*>([\s\S]*?)<\/section>/.exec(
      withoutBfMarks(await response.text()),
    )
  expect(section).not.toBeNull()
  return section?.[1] ?? ''
}

test('F45-AC50: Given a listing for a community meeting, When its external viewer opens, Then the card links to the meeting with its community and heading', async () => {
  await listDocument(source)
  await seedPublic(db, 'notes', 100, 'Notes')
  await seedTalkLink(db, {
    deckId: 'notes',
    url: meetingUrl,
    title: 'Reading meetup',
  })
  const section = await relatedLinks(externalDocumentPath(source))
  expect(section).toMatch(
    /<a class="related-link-card" href="\/link\/connpass.com\/event\/42"[^>]*>(?:(?!<\/a>)[\s\S])*?<small>Readers<\/small><strong>Reading meetup<\/strong>/,
  )
  expect(section.replace(/<[^>]*>/g, '')).not.toContain(meetingUrl)
})

test('F45-AC51: Given a listed native document with a meeting outside any community, When its external viewer opens, Then that meeting keeps its plain URL link', async () => {
  const native = TEST_ORIGIN + '/@owner/notes'
  await seedPublic(db, 'notes', 100, 'Notes')
  await listDocument(native)
  await seedTalkLink(db, {
    deckId: 'notes',
    url: 'https://other.connpass.com/event/73/',
  })
  const section = await relatedLinks(externalDocumentPath(native))
  const path = '/link/connpass.com/event/73'
  expect(section).toContain(
    `<li><a class="related-link" href="${path}">https://connpass.com/event/73</a></li>`,
  )
  expect(section).not.toContain(`class="related-link-card" href="${path}"`)
})

test('F45-AC49: Given an author-registered external slide with links inside and outside a community, When its viewer opens, Then the community link becomes a card and the other stays a chip', async () => {
  await seedDeck(db, 'talk')
  await db
    .prepare(
      'INSERT INTO external_slides (deck_id, source_url, normalized_url, title, frame_refusal, published_at, cover_expires_at) VALUES (?,?,?,?,?,?,?)',
    )
    .bind(
      'talk',
      source,
      source,
      'One',
      'x-frame-options',
      1,
      Date.now() + 60000,
    )
    .run()
  const article = {
    kind: 'article',
    url: 'https://group.connpass.com/notes',
    title: 'Reading notes',
  } as const
  await signIn(env, 'other', { id: '2' })
  await seedPublic(db, 'reply', 200, 'Reply', '2')
  await seedTalkLink(db, { deckId: 'reply', owner: '2', ...article })
  await seedTalkLink(db, { deckId: 'talk', ...article })
  await seedTalkLink(db, {
    deckId: 'talk',
    kind: 'article',
    url: 'https://notes.example/alone',
    title: 'Other notes',
  })
  await seedTalkLink(db, {
    deckId: 'talk',
    kind: 'article',
    url: 'https://group.connpass.com/untitled',
  })
  const section = await relatedLinks('/@owner/slides.example/one')
  // With no title, the card shows the site name, not the address (F45-AC45).
  expect(section).toContain('<strong>group.connpass.com</strong>')
  expect(section.replace(/<[^>]*>/g, '')).not.toContain(
    'https://group.connpass.com/untitled',
  )
  expect(section).toContain(
    '<a class="related-link-card" href="/link/group.connpass.com/notes" title="Readers Reading notes">',
  )
  expect(section).toContain(
    '<small>Readers</small><strong>Reading notes</strong>',
  )
  expect(section).not.toContain(article.url)
  expect(section).toMatch(
    /<a class="related-link" href="https:\/\/notes\.example\/alone"[^>]*>Other notes ↗<\/a>/,
  )
})

test('F45-AC50: Given a document listed at twelve meetings of a community, When its external viewer opens, Then only the first ten become cards and the rest stay plain links', async () => {
  for (let index = 1; index <= 12; index++) {
    const added = await addExternalTalk(db, {
      communityId: 77,
      addedBy: OWNER_ID,
      now: 100 + index,
      meetingUrl: `https://group.connpass.com/event/${index}/`,
      url: source,
      title: 'Talk',
      presenter: '',
      playerUrl: null,
    })
    expect(added.kind).toBe('added')
  }
  const section = await relatedLinks(externalDocumentPath(source))
  expect(section.match(/class="related-link-card"/g)).toHaveLength(10)
  expect(section.match(/<a class="related-link" href="\/link\//g)).toHaveLength(
    2,
  )
})
