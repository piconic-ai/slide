import { externalDocumentPath } from './external-document'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { and, eq, isNull } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { externalTalks, mutes, profilePictures } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
} from '../publication/test-support'
import { addExternalTalk } from './external-talk-store'
import { seedCommunity, seedTalkLink } from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)

beforeAll(async () => {
  await applyMigrations(env.DB)
  await signIn(env)
  await seedCommunity(env.DB, {
    id: 1,
    handle: 'conf',
    links: ['https://events.openwebconf.org/'],
  })
})
afterAll(() => platform.dispose())

test('F46-AC45: a direct visit collects distinct slides from all visible placements', async () => {
  const primary = 'https://talks.openwebconf.org/current'
  const common = 'https://talks.openwebconf.org/shared'
  const other = 'https://talks.openwebconf.org/other'
  const hidden = 'https://talks.openwebconf.org/hidden-meeting'
  for (const [meeting, source, title] of [
    ['first', primary, 'Current document'],
    ['second', primary, 'Current at second meeting'],
    ['removed', primary, 'Removed placement'],
    ['first', common, 'First shared listing'],
    ['second', common, 'Second shared listing'],
    ['second', other, 'Only at second meeting'],
    ['removed', hidden, 'Only at hidden placement'],
  ] as const) {
    const result = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 20,
      meetingUrl: 'https://events.openwebconf.org/' + meeting,
      url: source,
      title,
      presenter: source === other ? 'Other speaker' : '',
      playerUrl: null,
    })
    expect(result.kind).toBe('added')
  }
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 21 })
    .where(eq(externalTalks.title, 'Removed placement'))
  await seedPublic(env.DB, 'related-native', 22, 'Native material')
  await drizzle(env.DB)
    .insert(profilePictures)
    .values({ user_id: OWNER_ID, uploaded_at: 55 })
  for (const meeting of ['first', 'second']) {
    await seedTalkLink(env.DB, {
      deckId: 'related-native',
      url: 'https://events.openwebconf.org/' + meeting,
      kind: 'other',
    })
  }
  const open = () =>
    server.fetch(
      new Request(TEST_ORIGIN + '/view/talks.openwebconf.org/current'),
      { ...env, CONTENT_ORIGIN: 'https://slideusercontent.com' },
    )
  const response = await open()
  expect(response.status).toBe(200)
  const body = await response.text()
  expect(body).toMatch(/bf-s="CompactSlideCover_[^"]+"/)
  const scopes = (html: string) =>
    Array.from(html.matchAll(/ bf-s="([^"]+)"/g), (match) => match[1])
  expect(scopes(await (await open()).text())).toEqual(scopes(body))
  expect([
    ...body.matchAll(
      /<script[^>]+src="[^"]*\/CompactSlideCover\.tsx-[^"]+\.js"/g,
    ),
  ]).toHaveLength(1)
  const href = (slug: string) =>
    'href="/view/talks.openwebconf.org/' + slug + '"'
  expect(body.split('href="/@owner/related-native"')).toHaveLength(2)
  expect(body.split(href('shared'))).toHaveLength(2)
  expect(body).toContain('src="/avatars/' + OWNER_ID + '?v=u55"')
  expect(body).toContain('Other speaker')
  expect(body).toContain(href('other'))
  expect(body).not.toContain(href('hidden-meeting'))
  expect(body).not.toContain(href('current'))
  const reader = await signIn(env, 'reader', { id: '2' })
  await drizzle(env.DB).insert(mutes).values({
    muter_user_id: '2',
    muted_user_id: OWNER_ID,
    created_at: 24,
  })
  const muted = await server.fetch(
    new Request(TEST_ORIGIN + '/view/talks.openwebconf.org/current', {
      headers: { Cookie: reader },
    }),
    env,
  )
  const mutedBody = await muted.text()
  expect(mutedBody).not.toContain('href="/@owner/related-native"')
  expect(mutedBody).not.toContain('src="/avatars/' + OWNER_ID + '?v=u55"')
  expect(mutedBody).toContain(href('other'))
})

test('F46-AC45: linked and legacy external listings share a card and source identity', async () => {
  const primary = TEST_ORIGIN + '/@owner/current-linked'
  const other = TEST_ORIGIN + '/@owner/other-linked'
  const last = 'https://talks.openwebconf.org/last'
  for (const slug of ['current-linked', 'other-linked', 'native-only-peer'])
    await seedPublic(env.DB, slug, 22, slug)
  for (const [meeting, url, linkedDeckId] of [
    ['encoded', TEST_ORIGIN + '/%40ow%6eer/current-linked/03', undefined],
    ['edition', primary + '?edition=2', undefined],
    ['similar', primary + '-companion', undefined],
    ['legacy', primary + '/2', undefined],
    ['native', primary, 'current-linked'],
    ['legacy', other + '?edition=2', undefined],
    ['native', other, 'other-linked'],
    ['native', last, undefined],
  ] as const) {
    const result = await addExternalTalk(env.DB, {
      communityId: 1,
      addedBy: OWNER_ID,
      now: 30,
      meetingUrl: 'https://events.openwebconf.org/' + meeting,
      url,
      linkedDeckId,
      title: meeting + ' material',
      presenter: '',
      playerUrl: null,
    })
    expect(result.kind).toBe('added')
  }
  await seedTalkLink(env.DB, {
    deckId: 'current-linked',
    kind: 'other',
    url: 'https://events.openwebconf.org/legacy',
  })
  for (const deckId of ['current-linked', 'native-only-peer'])
    await seedTalkLink(env.DB, {
      deckId,
      kind: 'other',
      url: 'https://events.openwebconf.org/native-only',
    })
  const response = await server.fetch(
    new Request(TEST_ORIGIN + externalDocumentPath(primary + '/2')),
    env,
  )
  expect(response.status).toBe(200)
  const body = await response.text()
  expect(body).toContain('<h1>native material</h1>')
  expect(body.includes('href="' + primary + '/2"')).toBe(true)
  expect(body).toContain('href="/link/events.openwebconf.org/encoded"')
  expect(body).toContain('href="/link/events.openwebconf.org/edition"')
  expect(body).not.toContain('href="/link/events.openwebconf.org/similar"')
  expect(body).toContain('href="/link/events.openwebconf.org/native"')
  expect(body).toContain('href="/link/events.openwebconf.org/native-only"')
  expect(body).toContain('href="/@owner/native-only-peer"')
  expect(body.split('href="/@owner/other-linked"')).toHaveLength(2)
  expect(body).toContain('href="' + externalDocumentPath(last) + '"')
  expect(body).not.toContain(
    'href="' + externalDocumentPath(other + '?edition=2') + '"',
  )
  expect(body).not.toContain('href="/@owner/current-linked"')
  await drizzle(env.DB)
    .update(externalTalks)
    .set({ hidden_at: 31 })
    .where(
      and(
        eq(externalTalks.url, primary + '/2'),
        isNull(externalTalks.linked_deck_id),
      ),
    )
  expect(
    (
      await server.fetch(
        new Request(TEST_ORIGIN + externalDocumentPath(primary + '/2')),
        env,
      )
    ).status,
  ).toBe(404)
})

test('F46-AC45: a source in 110 meetings includes material from its last meeting', async () => {
  const source = 'https://talks.openwebconf.org/tour'
  await env.DB.prepare(`WITH RECURSIVE meetings(n) AS (
    SELECT 1 UNION ALL SELECT n + 1 FROM meetings WHERE n < 110
  ) INSERT INTO external_talks
    (community_id, gather_key, meeting_url, url, normalized_url, title, presenter, added_by, created_at)
    SELECT 1, 'https://events.openwebconf.org/tour/' || n, 'https://events.openwebconf.org/tour/' || n,
      ?, ?, 'Tour', '', ?, n FROM meetings`)
    .bind(source, source, OWNER_ID)
    .run()
  const result = await addExternalTalk(env.DB, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 111,
    meetingUrl: 'https://events.openwebconf.org/tour/110',
    url: 'https://talks.openwebconf.org/finale',
    title: 'Finale',
    presenter: '',
    playerUrl: null,
  })
  expect(result.kind).toBe('added')
  const response = await server.fetch(
    new Request(TEST_ORIGIN + externalDocumentPath(source)),
    env,
  )
  expect(response.status).toBe(200)
  expect(await response.text()).toContain(
    'href="/view/talks.openwebconf.org/finale"',
  )
})

test('F46-AC45: a legacy native page or edition URL excludes its resolved deck', async () => {
  const meetingUrl = 'https://events.openwebconf.org/legacy-native-urls'
  for (const deckId of ['legacy-source', 'legacy-peer']) {
    await seedPublic(env.DB, deckId, 100, deckId)
    await seedTalkLink(env.DB, { deckId, kind: 'other', url: meetingUrl })
  }
  for (const suffix of ['/2', '?edition=2']) {
    const url = TEST_ORIGIN + '/@owner/legacy-source' + suffix
    expect(
      (
        await addExternalTalk(env.DB, {
          communityId: 1,
          addedBy: OWNER_ID,
          now: 100,
          meetingUrl,
          url,
          title: 'Legacy source',
          presenter: '',
          playerUrl: null,
        })
      ).kind,
    ).toBe('added')
    const response = await server.fetch(
      new Request(TEST_ORIGIN + externalDocumentPath(url)),
      env,
    )
    expect(response.status).toBe(200)
    const body = await response.text()
    expect(body.includes('href="/@owner/legacy-source"')).toBe(false)
    expect(body).toContain('href="/@owner/legacy-peer"')
  }
})
