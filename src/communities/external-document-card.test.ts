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

async function read(path: string) {
  const response = await server.fetch(new Request(TEST_ORIGIN + path), env)
  expect(response.status).toBe(200)
  return withoutBfMarks(await response.text())
}
const eventOf = (page: string) =>
  /<a class="author-event"[^]*?<\/a>/.exec(page)?.[0]
function linksOf(page: string) {
  const section =
    /<section class="related-links"[^>]*>([\s\S]*?)<\/section>/.exec(page)
  expect(section).not.toBeNull()
  return section?.[1] ?? ''
}
const relatedLinks = async (path: string) => linksOf(await read(path))

test('F45-AC64: Given a listing for a community meeting, When its external viewer opens, Then the meeting is named once, where a presenter would be, by the heading of its page', async () => {
  await listDocument(source)
  await seedPublic(db, 'notes', 100, 'Notes')
  await seedTalkLink(db, {
    deckId: 'notes',
    url: meetingUrl,
    title: 'Reading meetup',
  })
  const page = await read(externalDocumentPath(source))
  expect(eventOf(page)).toMatch(
    /href="\/link\/connpass.com\/event\/42" title="Reading meetup">/,
  )
  expect(page).not.toContain('class="related-links"')
  expect(page.replace(/<[^>]*>/g, '')).not.toContain(meetingUrl)
})

test('F45-AC64: Given a listed native document with a meeting outside any community, When its external viewer opens, Then that meeting is shown by its address', async () => {
  const native = TEST_ORIGIN + '/@owner/notes'
  await seedPublic(db, 'notes', 100, 'Notes')
  await listDocument(native)
  await seedTalkLink(db, {
    deckId: 'notes',
    url: 'https://other.connpass.com/event/73/',
  })
  // The page of an article that two authors carry is no meeting.
  await signIn(env, 'other', { id: '2' })
  await seedPublic(db, 'reply', 200, 'Reply', '2')
  const article = { kind: 'article', url: 'https://zine.example/a/b' } as const
  await seedTalkLink(db, { deckId: 'reply', owner: '2', ...article })
  await seedTalkLink(db, { deckId: 'notes', ...article })
  const section = await relatedLinks(externalDocumentPath(native))
  const path = '/link/connpass.com/event/73'
  const rowOf = (href: string) =>
    section.split('<li>').find((part) => part.includes(href))
  expect(rowOf('/link/zine.example/a/b')).toContain('>記事 </span>')
  const row = rowOf(path)
  expect(row).toContain('>イベント </span>')
  expect(row).toContain(`<a class="related-link" href="${path}">`)
  expect(row).toContain('>https://connpass.com/event/73</span>')
  expect(row).not.toContain('Readers')
})

test('F45-AC63: Given an author-registered external slide with links inside and outside a community, When its viewer opens, Then the community link leads to its page and the other to the site', async () => {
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
  const post = 'https://x.com/speaker/status/20'
  await seedTalkLink(db, { deckId: 'talk', kind: 'other', url: post })
  await seedTalkLink(db, {
    deckId: 'talk',
    url: meetingUrl,
    title: 'Reading meetup',
  })
  const page = await read('/@owner/slides.example/one')
  // The event stands with the name of the author, and not among the links.
  expect(eventOf(page)).toContain('href="/link/connpass.com/event/42"')
  const section = linksOf(page)
  expect(section).not.toContain('Reading meetup')
  // With no title it shows the site name, not the address (F45-AC61).
  expect(section).toContain(
    '<span class="related-link-title">group.connpass.com</span>',
  )
  expect(section.replace(/<[^>]*>/g, '')).not.toContain(
    'https://group.connpass.com/untitled',
  )
  expect(section).toContain(
    '<a class="related-link" href="/link/group.connpass.com/notes">',
  )
  const row = section
    .split('<li>')
    .find((part) => part.includes('Reading notes'))
  expect(row).toContain('<p class="related-link-under">Readers</p>')
  expect(section).not.toContain(article.url)
  // Its policy lets no post on X stand here, so the link to one stays (F03-AC210).
  expect(section).toContain(`<a class="related-link" href="${post}"`)
  expect(section).not.toContain('<iframe')
  expect(section).toMatch(
    /<a class="related-link" href="https:\/\/notes\.example\/alone"[^>]*data-link-check[^]*?>Other notes<\/span><\/a>/,
  )
})

test('F45-AC64: Given a document listed at twelve meetings of a community, When its external viewer opens, Then only the first ten name the community and the rest are shown by their address', async () => {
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
  const rows = section
    .split('<li>')
    .filter((row) => row.includes('<a class="related-link" href="/link/'))
  // The first of the ten stands under the name.
  expect(rows.map((row) => row.includes('>Readers</p>'))).toEqual([
    ...Array<boolean>(9).fill(true),
    false,
    false,
  ])
  for (const row of rows.slice(9))
    expect(row).toMatch(/title">https:\/\/[^<]*event\/\d+/)
})
