import { externalDocumentPath } from './external-document'
import { readCommunityTalks } from './page-store'
import { count, eq, inArray } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import {
  communities,
  communityAdmins,
  communityLinks,
  communityFeedEvents,
  lumaEventAliases,
  externalTalks,
} from '../db/schema'
import { addEventAliases } from '../feeds/alias-store'
import { applyMigrations } from '../db/test-migrations'
import { gatheringSlides } from '../links/test-gathering-page'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { seedTalkLink } from './test-communities'
import {
  addExternalTalk,
  updateExternalTalk,
  updateMeetingTalk,
  updateMeetingTalkUrl,
  removeVisibleMeetingTalk,
} from './external-talk-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
beforeAll(async () => {
  await applyMigrations(database)
  await db.insert(communities).values([
    { id: 1, name: 'First', color: 'red', created_at: 1 },
    { id: 2, name: 'Second', color: 'navy', created_at: 1 },
  ])
  await db.insert(communityAdmins).values(
    [1, 2].map((community_id) => ({
      community_id,
      user_id: 'organizer',
      added_at: 100,
    })),
  )
  await db.insert(communityLinks).values(
    [
      'group.connpass.com',
      'other.connpass.com',
      'events.example',
      'www.events.example',
    ].map((host, i) => ({
      community_id: (i % 2) + 1,
      url: `https://${host}/`,
      kind: 'web' as const,
      host,
      created_at: 100,
    })),
  )
})
afterAll(() => platform.dispose())

const input = {
  communityId: 1,
  meetingUrl: 'https://group.connpass.com/event/123/',
  url: 'https://slides.example/one',
  title: 'One',
  presenter: 'A',
  playerUrl: null,
  addedBy: 'organizer',
  now: 100,
}

test('F46-AC7: Given two spellings of one slide URL, When submitted concurrently to the same gathering, Then one is saved and the other is refused as a duplicate', async () => {
  const results = await Promise.all([
    addExternalTalk(database, input),
    addExternalTalk(database, {
      ...input,
      communityId: 2,
      meetingUrl: 'https://other.connpass.com/event/123/',
      url: 'http://www.slides.example/one/?utm_source=a#p2',
    }),
  ])
  expect(results.map((result) => result.kind).sort()).toEqual([
    'added',
    'duplicate',
  ])
  const rows = await db
    .select()
    .from(externalTalks)
    .where(eq(externalTalks.gather_key, 'https://connpass.com/event/123'))
  expect(rows).toHaveLength(1)
  expect(rows[0].meeting_url).toBe(
    results[0].kind === 'added'
      ? input.meetingUrl
      : 'https://other.connpass.com/event/123/',
  )
  expect(rows[0]).toMatchObject({
    normalized_url: input.url,
    title: 'One',
    presenter: 'A',
    player_url: null,
    added_by: 'organizer',
    created_at: 100,
  })
  expect(
    await addExternalTalk(database, {
      ...input,
      meetingUrl: 'https://group.connpass.com/event/456/',
    }),
  ).toMatchObject({ kind: 'added' })
})

test('F46-AC8: Given a gathering with 99 external slides, When two organizers add distinct slides at once, Then the 100th is saved and the other is refused as full', async () => {
  const meetingUrl = 'https://events.example/november'
  const row = { ...input, meetingUrl }
  for (let n = 1; n <= 99; n++) {
    const result = await addExternalTalk(database, {
      ...row,
      url: `https://slides.example/${n}`,
    })
    expect(result.kind).toBe('added')
  }
  const results = await Promise.all([
    addExternalTalk(database, { ...row, url: 'https://slides.example/100' }),
    addExternalTalk(database, {
      ...row,
      communityId: 2,
      meetingUrl: 'https://www.events.example/november',
      url: 'https://slides.example/101',
    }),
  ])
  expect(results.map((result) => result.kind).sort()).toEqual(['added', 'full'])
  expect(
    await db
      .select({ total: count() })
      .from(externalTalks)
      .where(eq(externalTalks.gather_key, meetingUrl))
      .get(),
  ).toEqual({ total: 100 })
  expect(
    await addExternalTalk(database, {
      ...row,
      url: 'https://slides.example/1',
    }),
  ).toEqual({ kind: 'duplicate' })
})

test('F46-AC2: Given a person who is not an admin, When adding to a matching gathering, Then the write is refused', async () => {
  const url = 'https://slides.example/unauthorized'
  expect(
    await addExternalTalk(database, { ...input, url, addedBy: 'other' }),
  ).toEqual({ kind: 'forbidden' })
  expect(
    await db.select().from(externalTalks).where(eq(externalTalks.url, url)),
  ).toHaveLength(0)
})

test('F46-AC3: Given a calendar that lists a gathering with no hosted slides, When an admin adds a talk using its Luma alias, Then it is saved under the named gathering', async () => {
  const [link] = await db
    .insert(communityLinks)
    .values({
      community_id: 1,
      kind: 'luma',
      url: 'https://api.luma.com/ics/get?entity=calendar&id=cal-demo',
      host: null,
      created_at: 100,
    })
    .returning()
  const meetingUrl = 'https://lu.ma/event/evt-123'
  const key = 'https://luma.com/team-meeting'
  await db.insert(lumaEventAliases).values({
    alias_key: 'https://luma.com/event/evt-123',
    event_key: key,
    added_at: 100,
  })
  await db
    .insert(communityFeedEvents)
    .values({ link_id: link.id, event_key: key, added_at: 100 })
  const added = await addExternalTalk(database, { ...input, meetingUrl })
  expect(added.kind).toBe('added')
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.gather_key, key))
      .get(),
  ).toMatchObject({ meeting_url: meetingUrl, community_id: 1 })
})

test('F46-AC4: Given an admin and an unrelated gathering, When adding a slide, Then there is a mismatch reason and nothing is stored', async () => {
  const meetingUrl = 'https://other.connpass.com/event/654/'
  expect(await addExternalTalk(database, { ...input, meetingUrl })).toEqual({
    kind: 'meetingUrl',
  })
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl)),
  ).toHaveLength(0)
})

test('F46-AC1: Given a public event already in the community, When its admin adds a slide from its canonical gathering URL, Then that event receives the slide', async () => {
  await signIn(testEnv(platform.env))
  await seedPublic(database, 'hosted', 100, 'Hosted')
  await seedTalkLink(database, {
    deckId: 'hosted',
    url: 'https://group.connpass.com/event/789/',
  })
  const meetingUrl = 'https://connpass.com/event/789/'
  expect((await addExternalTalk(database, { ...input, meetingUrl })).kind).toBe(
    'added',
  )
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .get(),
  ).toMatchObject({
    gather_key: 'https://connpass.com/event/789',
    community_id: 1,
  })
})

const add = (meetingUrl: string, url: string) =>
  addExternalTalk(database, { ...input, meetingUrl, url })

const correctUrl = (row: typeof externalTalks.$inferSelect, url: string) =>
  updateExternalTalk(
    database,
    {
      userId: input.addedBy,
      communityId: row.community_id,
      talkId: row.id,
      pageUrl: row.gather_key,
      url: row.url,
    },
    { ...input, url, title: 'Corrected' },
    null,
  )

test('F46-AC7 F46-AC8 F46-AC10 F30-AC75: Given 99 talks saved under a Luma ID, When the feed later names the meeting, Then both addresses share duplicate checks and the final slot', async () => {
  const aliasKey = 'https://luma.com/event/evt-late'
  const eventKey = 'https://luma.com/late-name'
  const [feed] = await db
    .insert(communityLinks)
    .values({
      community_id: 1,
      url: 'https://api.luma.com/ics/get?entity=calendar&id=cal-late',
      kind: 'luma',
      host: null,
      created_at: 100,
    })
    .returning()
  await db
    .insert(communityFeedEvents)
    .values({ link_id: feed.id, event_key: aliasKey, added_at: 100 })
  for (let i = 0; i < 99; i++)
    expect((await add(aliasKey, `https://slides.example/late/${i}`)).kind).toBe(
      'added',
    )

  await addEventAliases(database, [{ aliasKey, eventKey }], 101)
  expect
    .soft(await add(eventKey, 'https://slides.example/late/0#again'))
    .toEqual({ kind: 'duplicate' })
  const final = await Promise.all([
    add(aliasKey, 'https://slides.example/late/a'),
    add(eventKey, 'https://slides.example/late/b'),
  ])
  expect(final.map((result) => result.kind).sort()).toEqual(['added', 'full'])
  expect(
    await db
      .select({ key: externalTalks.gather_key, total: count() })
      .from(externalTalks)
      .where(inArray(externalTalks.gather_key, [aliasKey, eventKey]))
      .groupBy(externalTalks.gather_key)
      .orderBy(externalTalks.gather_key),
  ).toEqual([
    { key: aliasKey, total: 99 },
    { key: eventKey, total: 1 },
  ])
  const lateRows = await db
    .select()
    .from(externalTalks)
    .where(inArray(externalTalks.gather_key, [aliasKey, eventKey]))
  const beforeAlias = lateRows.find((row) => row.gather_key === aliasKey)!
  const afterAlias = lateRows.find((row) => row.gather_key === eventKey)!
  for (const [current, other] of [
    [beforeAlias, afterAlias],
    [afterAlias, beforeAlias],
  ]) {
    expect(await correctUrl(current, other.url + '#from-alias')).toBe(
      'duplicate',
    )
    expect(
      await updateMeetingTalkUrl(
        database,
        {
          communityId: current.community_id,
          userId: input.addedBy,
          talkId: current.id,
        },
        eventKey,
        current.url,
        other.url + '#from-alias',
        null,
      ),
    ).toBe('duplicate')
  }
  // Two rows saved before their gathering keys converged can already be duplicates.
  await db
    .update(externalTalks)
    .set({
      url: beforeAlias.url + '#named',
      normalized_url: beforeAlias.normalized_url,
    })
    .where(eq(externalTalks.id, afterAlias.id))
  expect(await correctUrl(beforeAlias, beforeAlias.url)).toBe('updated')
  expect(await correctUrl(beforeAlias, beforeAlias.url + '#named')).toBe(
    'duplicate',
  )
  const env = testEnv(platform.env)
  await signIn(env)
  await seedPublic(database, 'named', 100, 'Named meeting')
  await seedTalkLink(database, { deckId: 'named', url: eventKey })
  const response = await server.fetch(
    new Request(TEST_ORIGIN + '/link/luma.com/late-name'),
    env,
  )
  const html = await response.text()
  const links = (await readCommunityTalks(database, 1, null)).links
  expect(links.map((link) => link.url)).not.toContain(aliasKey)
  expect(links.filter((link) => link.url === eventKey)).toHaveLength(1)
  expect(
    links.find((link) => link.url === eventKey)?.externalTalks,
  ).toHaveLength(100)
  const listed = gatheringSlides(html).filter(({ cover }) =>
    cover?.includes('/external-talk/'),
  )
  expect(listed).toHaveLength(100)
  expect(listed.map(({ href }) => href)).toContain(
    '/view/slides.example/late/0',
  )
})

test('F46-AC7 F46-AC8 F46-AC34: Given a web root that redirects to a public event, When adding through either host, Then the event shares its duplicates and capacity and a later separate www event can correct its own listing', async () => {
  const env = testEnv(platform.env)
  const bare = 'https://group.example/'
  const www = 'https://www.group.example/'
  await db.insert(communityLinks).values(
    [bare, www].map((url) => ({
      community_id: 1,
      url,
      host: new URL(url).host,
      kind: 'web' as const,
      created_at: 100,
    })),
  )
  const firstUrl = 'https://slides.example/web-root'
  expect((await add(www, firstUrl)).kind).toBe('added')
  expect(
    await db
      .select({ key: externalTalks.gather_key })
      .from(externalTalks)
      .where(eq(externalTalks.url, firstUrl))
      .get(),
  ).toEqual({ key: bare })

  await signIn(env)
  await seedPublic(database, 'bare-root', 100, 'Bare root talk')
  await seedTalkLink(database, { deckId: 'bare-root', url: bare })
  const open = (path: string) =>
    server.fetch(new Request(TEST_ORIGIN + path), env)
  const fromWww = await open('/link/www.group.example/')
  expect(fromWww.status).toBe(301)
  expect(fromWww.headers.get('location')).toBe('/link/group.example/')
  const fromBare = await open('/link/group.example/')
  expect(fromBare.status).toBe(301)
  expect(fromBare.headers.get('location')).toBe('/link/group.example')
  const page = await open('/link/group.example')
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('Bare root talk')

  expect
    .soft(await add(bare, firstUrl + '#again'))
    .toEqual({ kind: 'duplicate' })
  const another = 'https://slides.example/web-root-next'
  expect((await add(www, another)).kind).toBe('added')
  expect(
    await db
      .select({ key: externalTalks.gather_key })
      .from(externalTalks)
      .where(eq(externalTalks.url, another))
      .get(),
  ).toEqual({ key: 'https://group.example' })
  expect
    .soft(await add(bare, another + '#again'))
    .toEqual({ kind: 'duplicate' })
  const beforeRoot = (await db
    .select()
    .from(externalTalks)
    .where(eq(externalTalks.url, firstUrl))
    .get())!
  expect(await correctUrl(beforeRoot, another + '#from-root')).toBe('duplicate')
  for (let n = 2; n < 99; n++)
    expect((await add(www, `https://slides.example/web-root/${n}`)).kind).toBe(
      'added',
    )
  const last = await Promise.all([
    add(bare, 'https://slides.example/web-root/a'),
    add(www, 'https://slides.example/web-root/b'),
  ])
  expect.soft(last.map((row) => row.kind).sort()).toEqual(['added', 'full'])

  await seedPublic(database, 'www-root', 100, 'Separate www talk')
  await seedTalkLink(database, { deckId: 'www-root', url: www })
  const separate = await open('/link/www.group.example')
  expect(separate.status).toBe(200)
  expect(await separate.text()).toContain('Separate www talk')
  const added = await add(www, firstUrl)
  if (added.kind !== 'added') throw Error(added.kind)
  const corrected = 'https://slides.example/corrected-www-root'
  expect(
    await updateMeetingTalkUrl(
      database,
      {
        talkId: added.id,
        communityId: input.communityId,
        userId: input.addedBy,
      },
      www,
      firstUrl,
      corrected,
      null,
    ),
  ).toBe('updated')
  expect(await (await open('/link/www.group.example')).text()).toContain(
    externalDocumentPath(corrected),
  )
})

test('F46-AC7 F46-AC9: Given two listed talks, When concurrent edits use the same normalized URL, Then exactly one row changes and its old player is cleared', async () => {
  const meetingUrl = 'https://events.example/correction'
  const playerUrl =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  const firstUrl = 'https://speakerdeck.com/author/first'
  const secondUrl = 'https://speakerdeck.com/author/second'
  for (const url of [firstUrl, secondUrl]) {
    expect(
      (
        await addExternalTalk(database, {
          ...input,
          meetingUrl,
          url,
          playerUrl,
        })
      ).kind,
    ).toBe('added')
  }
  const listed = () =>
    db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .orderBy(externalTalks.id)
  const before = await listed()
  const urls = [
    'https://speakerdeck.com/author/corrected',
    'https://speakerdeck.com/author/corrected#slide-1',
  ]
  const results = await Promise.all(
    before.map((row, index) => correctUrl(row, urls[index])),
  )
  expect(results.toSorted()).toEqual(['duplicate', 'updated'])
  expect(await listed()).toEqual(
    before.map((row, index) =>
      results[index] === 'updated'
        ? {
            ...row,
            url: urls[index],
            normalized_url: urls[0],
            title: 'Corrected',
            player_url: null,
          }
        : row,
    ),
  )
})

test('F46-AC9: Given a URL read before another edit, When a write races with the correction, Then the stale write cannot change the row', async () => {
  const meetingUrl = 'https://events.example/stale'
  const url = 'https://speakerdeck.com/author/original'
  expect((await add(meetingUrl, url)).kind).toBe('added')
  const before = (await db
    .select()
    .from(externalTalks)
    .where(eq(externalTalks.meeting_url, meetingUrl))
    .get())!
  const corrected = 'https://speakerdeck.com/author/new'
  const player =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  const snapshot = {
    userId: input.addedBy,
    communityId: input.communityId,
    talkId: before.id,
    pageUrl: meetingUrl,
    url,
  }
  expect(
    await updateExternalTalk(
      database,
      snapshot,
      { ...input, url: corrected },
      player,
    ),
  ).toBe('updated')
  expect(
    await updateExternalTalk(
      database,
      snapshot,
      { ...input, title: 'Stale', url },
      null,
    ),
  ).toBe('stale')
  expect(
    await updateExternalTalk(
      database,
      { ...snapshot, userId: 'not-admin' },
      { ...input, url },
      null,
    ),
  ).toBe('notFound')
  expect(
    await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.id, before.id))
      .get(),
  ).toEqual({
    ...before,
    url: corrected,
    normalized_url: corrected,
    player_url: player,
  })
})

test('Given a listed talk, When its URL is corrected after separate edits, Then the listed URL must still match and the other fields survive', async () => {
  const meetingUrl = 'https://events.example/listed-correction'
  const url = 'https://speakerdeck.com/author/listed'
  const player =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  const added = await addExternalTalk(database, {
    ...input,
    meetingUrl,
    url,
    playerUrl: player,
  })
  expect(added.kind).toBe('added')
  if (added.kind !== 'added') throw Error(added.kind)
  const target = {
    communityId: input.communityId,
    userId: input.addedBy,
    talkId: added.id,
  }
  const read = () =>
    db.select().from(externalTalks).where(eq(externalTalks.id, added.id)).get()
  await updateMeetingTalk(database, target, meetingUrl, {
    title: 'Revised title',
  })
  await updateMeetingTalk(database, target, meetingUrl, {
    presenterPostUrl: 'https://posts.example/revised',
  })
  const before = await read()
  expect(
    await updateMeetingTalkUrl(database, target, meetingUrl, url, url, null),
  ).toBe('updated')
  expect(await read()).toEqual(before)
  const corrected = url + '-corrected'
  expect(
    await updateMeetingTalkUrl(
      database,
      target,
      meetingUrl,
      url,
      corrected,
      null,
    ),
  ).toBe('updated')
  expect(
    await updateMeetingTalkUrl(database, target, meetingUrl, url, url, player),
  ).toBe('stale')
  expect(await read()).toEqual({
    ...before,
    url: corrected,
    normalized_url: corrected,
    player_url: null,
  })
  expect(
    await updateMeetingTalkUrl(
      database,
      target,
      meetingUrl,
      corrected,
      corrected,
      player,
    ),
  ).toBe('updated')
  expect(await read()).toEqual({
    ...before,
    url: corrected,
    normalized_url: corrected,
    player_url: player,
  })
})

test('Given an existing row, When it falls outside the managed gathering, Then a URL correction returns notFound without changing it', async () => {
  const meetingUrl = 'https://events.example/listed-scope'
  const added = await add(meetingUrl, input.url)
  expect(added.kind).toBe('added')
  if (added.kind !== 'added') throw Error(added.kind)
  const target = {
    communityId: input.communityId,
    userId: input.addedBy,
    talkId: added.id,
  }
  const corrected = input.url + '-corrected'
  const correct = (communityId: number, userId: string, page: string) =>
    updateMeetingTalkUrl(
      database,
      { ...target, communityId, userId },
      page,
      input.url,
      corrected,
      null,
    )
  expect(await correct(2, input.addedBy, meetingUrl)).toBe('notFound')
  expect(await correct(1, 'another-user', meetingUrl)).toBe('notFound')
  expect(await correct(1, input.addedBy, meetingUrl + '-other')).toBe(
    'notFound',
  )
  await db
    .update(externalTalks)
    .set({ hidden_at: 1 })
    .where(eq(externalTalks.id, added.id))
  expect(await correct(1, input.addedBy, meetingUrl)).toBe('notFound')
  expect(
    await db
      .select({ url: externalTalks.url })
      .from(externalTalks)
      .where(eq(externalTalks.id, added.id))
      .get(),
  ).toEqual({ url: input.url })
})

test('Given a listing correction with several fields, When its URL is duplicate or stale, Then every field stays intact and a valid correction updates them together', async () => {
  const meetingUrl = 'https://events.example/atomic-listing'
  const url = input.url + '/atomic'
  const taken = url + '/taken'
  const added = await add(meetingUrl, url)
  if (added.kind !== 'added') throw Error(added.kind)
  expect((await add(meetingUrl, taken)).kind).toBe('added')
  const target = {
    communityId: input.communityId,
    userId: input.addedBy,
    talkId: added.id,
  }
  const read = () =>
    db.select().from(externalTalks).where(eq(externalTalks.id, added.id)).get()
  const original = await read()
  const fields = {
    title: 'Combined correction',
    presenterPostUrl: 'https://announcements.example/post',
  }
  const update = (before: string, after: string) =>
    updateMeetingTalkUrl(
      database,
      target,
      meetingUrl,
      before,
      after,
      null,
      fields,
    )
  expect(await update(url, taken)).toBe('duplicate')
  expect(await read()).toEqual(original)
  const corrected = url + '/corrected'
  expect(await update(taken, corrected)).toBe('stale')
  expect(await read()).toEqual(original)
  expect(await update(url, corrected)).toBe('updated')
  expect(await read()).toEqual({
    ...original,
    url: corrected,
    normalized_url: corrected,
    title: fields.title,
    presenter_post_url: fields.presenterPostUrl,
  })
})

test('Given an admin of two gatherings, When removing a visible listing from a specified gathering, Then the listing must still belong to that gathering', async () => {
  const meetingUrl = 'https://group.connpass.com/event/818/'
  const added = await add(meetingUrl, input.url)
  if (added.kind !== 'added') throw Error(added.kind)
  const target = {
    communityId: input.communityId,
    userId: input.addedBy,
    talkId: added.id,
  }
  expect(
    await removeVisibleMeetingTalk(
      database,
      target,
      'https://group.connpass.com/event/819/',
    ),
  ).toBe(false)
  expect(await removeVisibleMeetingTalk(database, target, meetingUrl)).toBe(
    true,
  )
})
