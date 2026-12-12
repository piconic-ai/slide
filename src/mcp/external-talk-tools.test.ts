import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import type { Client } from '@modelcontextprotocol/client'
import server from '../app/routes'
import { externalDocumentPath } from '../communities/external-document'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import {
  communityLinks,
  communityModerators,
  communityFeedEvents,
  externalTalkReports,
  externalTalks,
  lumaEventAliases,
  mcpGrants,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  TEST_ORIGIN,
  OWNER_ID,
  seedPublic,
  signIn,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { saveExternalReport } from '../reports/external-store'
import { callTool, connectAgent, mcpClient } from './test-connect'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const env = withInvited(testEnv(platform.env))
let client: Client
const meeting = {
  communityId: 1,
  meetingUrl: 'https://study.connpass.com/event/123/',
}
const slide = {
  ...meeting,
  slideUrl: 'https://speakerdeck.com/speaker/intro',
  title: 'Intro',
  presenter: 'A',
  playerUrl: 'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef',
}

beforeAll(async () => {
  await applyMigrations(database)
  const owner = await signIn(env, 'alice')
  for (const [id, handle] of [
    [1, 'study'],
    [2, 'second'],
  ] as const) {
    await seedCommunity(database, {
      id,
      handle,
      name: 'Study group',
      links: ['https://' + handle + '.connpass.com/'],
    })
  }
  await signIn(env, 'bob', { id: 'bob' })
  await seedCommunity(database, {
    id: 99,
    handle: 'foreign',
    creator: 'bob',
    links: ['https://foreign.connpass.com/'],
  })
  client = await mcpClient(
    env,
    (await connectAgent(env, owner)).tokens.access_token,
  )
})
afterAll(async () => {
  await client.close()
  await platform.dispose()
})

const db = drizzle(database)
const add = async (fields: Record<string, unknown> = {}) =>
  (
    await callTool(client, 'save', {
      object: 'external_talk_listing',
      ...slide,
      ...fields,
    })
  ).data
const list = async (fields: Record<string, unknown> = {}) =>
  (
    await callTool(client, 'get', {
      object: 'external_talk_listing',
      ...meeting,
      ...fields,
    })
  ).data.talks
const remove = async (communityId: number, listingId: unknown) =>
  (
    await callTool(client, 'remove', {
      object: 'external_talk_listing',
      communityId,
      listingId,
    })
  ).data
const updateListing = (args: Record<string, unknown>) =>
  callTool(client, 'save', { object: 'external_talk_listing', ...args })

const byPage = (rest: string, fields: Record<string, unknown> = {}) =>
  callTool(client, 'save', {
    object: 'external_talk_listing',
    gatheringUrl: TEST_ORIGIN + '/link/' + rest,
    slideUrl: slide.slideUrl,
    title: slide.title,
    ...fields,
  })

test('Given a moderator with a connected agent, When adding, finding by reader URL, and removing a listing, Then revoking the role immediately prevents further writes', async () => {
  const communityId = 99
  const rest = 'connpass.com/event/456'
  const meetingUrl = 'https://foreign.connpass.com/event/456/'
  await db
    .insert(communityModerators)
    .values({ community_id: communityId, user_id: OWNER_ID, added_at: 1 })
  const { listingId } = await add({ communityId, meetingUrl })
  expect(listingId).toEqual(expect.any(Number))
  expect(
    (
      await updateListing({
        gatheringUrl: TEST_ORIGIN + '/link/' + rest,
        listingId,
        changes: { title: 'Updated' },
      })
    ).isError,
  ).toBeFalsy()
  expect(await list({ communityId, meetingUrl })).toEqual([
    expect.objectContaining({ listingId, title: 'Updated' }),
  ])
  expect(await remove(communityId, listingId)).toEqual({ removed: true })
  await db.delete(communityModerators)
  expect((await add({ communityId, meetingUrl })).error).toBe(
    'not_community_admin',
  )
})

test('F46-AC23 F46-AC15: Given a community admin, When the agent adds, lists and removes an external slide, Then only the originating community can manage it', async () => {
  const { listingId: id } = await add()
  expect(id).toEqual(expect.any(Number))
  expect(await list()).toEqual([
    {
      listingId: id,
      slideUrl: slide.slideUrl,
      title: 'Intro',
      presenter: 'A',
      playerUrl: slide.playerUrl,
      announcementUrl: null,
    },
  ])
  expect(await list({ communityId: 2 })).toEqual([])
  expect((await remove(2, id)).error).toBe('unknown_external_talk')
  expect((await add({ slideUrl: slide.slideUrl + '#page' })).error).toBe(
    'duplicate',
  )
  expect(await remove(1, id)).toEqual({ removed: true })
  expect(await list()).toEqual([])
})

test('F46-AC23: Given a reported external slide, When its administrator removes it, Then the agent confirms removal', async () => {
  const { listingId: id } = await add({
    slideUrl: 'https://slides.example/reported',
  })
  const target = { id: Number(id), pageUrl: meeting.meetingUrl }
  expect(
    await saveExternalReport(
      database,
      target,
      'bob',
      { reason: 'other', note: '' },
      100,
    ),
  ).toBe(true)
  expect(await remove(1, id)).toEqual({ removed: true })
  expect(await list()).toEqual([])
})

test('F46-AC15: Given an unsupported player URL, When the agent adds an external slide, Then it gets the reason and no row is saved', async () => {
  expect(
    (await add({ playerUrl: 'https://other.example/player/123' })).error,
  ).toBe('unsupported_player_url')
  expect(await list()).toEqual([])
})

test('F46-AC23: Given a hidden external slide, When its administrator resubmits, lists or removes it, Then it stays hidden and stored', async () => {
  const url = 'https://slides.example/hidden'
  await seedPublic(database, 'hidden-meeting', 100, 'Public meeting')
  await seedTalkLink(database, {
    deckId: 'hidden-meeting',
    url: meeting.meetingUrl,
  })
  const { listingId: id } = await add({ slideUrl: url })
  await db
    .update(externalTalks)
    .set({ hidden_at: 100 })
    .where(eq(externalTalks.id, Number(id)))
  expect(await list()).toEqual([])
  expect(
    (
      await byPage('connpass.com/event/123/', {
        slideUrl: url,
        title: 'New title',
      })
    ).data,
  ).toEqual({ alreadyListed: true })
  expect(
    (
      await callTool(client, 'save', {
        object: 'external_talk_listing',
        gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
        listingId: id,
        changes: { title: 'Updated' },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateListing({
        gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
        listingId: id,
        expectedSlideUrl: url,
        changes: { slideUrl: slide.slideUrl },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect((await remove(1, id)).error).toBe('unknown_external_talk')
  expect(
    await db
      .select({ hidden: externalTalks.hidden_at, title: externalTalks.title })
      .from(externalTalks)
      .where(eq(externalTalks.id, Number(id)))
      .get(),
  ).toEqual({ hidden: 100, title: slide.title })
})

test.each(['gathering', 'community'])(
  'F46-AC23: Given a slide still visible only on the %s page, When its administrator lists and removes it, Then the row is returned and removed',
  async (surface) => {
    const communityId = surface === 'gathering' ? 10 : 11
    const bare = 'https://' + surface + '.example/'
    const www = 'https://www.' + surface + '.example/'
    await seedCommunity(database, {
      id: communityId,
      handle: surface,
      links: [bare, www],
    })
    const original = surface === 'gathering' ? www : bare
    const args = { communityId, meetingUrl: bare }
    const { listingId: id } = await add({ communityId, meetingUrl: original })
    if (surface === 'community') {
      await seedPublic(database, 'article', 100, 'Community article')
      await seedTalkLink(database, {
        deckId: 'article',
        url: www,
        kind: 'article',
      })
    }
    await seedPublic(database, surface, 100, 'Gathering')
    await seedTalkLink(database, { deckId: surface, url: bare })
    await db.delete(communityLinks).where(eq(communityLinks.url, original))
    expect(await list(args)).toEqual([
      expect.objectContaining({ listingId: id }),
    ])
    expect((await remove(communityId, id)).removed).toBe(true)
  },
)

test('F46-AC26: Given a reader page with one of 18 slides already listed, When an agent submits the list, Then it skips the existing slide and adds the other 17', async () => {
  const meetingUrl = 'https://study.connpass.com/event/426/'
  const urls = Array.from(
    { length: 18 },
    (_, i) => 'https://slides.example/series/' + i,
  )
  await add({ meetingUrl, slideUrl: urls[0], title: 'Original' })
  for (const [i, url] of urls.entries()) {
    const reply = await byPage('connpass.com/event/426/', {
      slideUrl: url + '#page',
    })
    expect(reply.isError).toBe(false)
    expect(reply.data).toEqual(
      i === 0 ? { alreadyListed: true } : { listingId: expect.any(Number) },
    )
  }
  const rows = await list({ meetingUrl })
  expect(rows).toHaveLength(18)
  expect(rows).toContainEqual(
    expect.objectContaining({ slideUrl: urls[0], title: 'Original' }),
  )
})

test('F46-AC26: Given eligible communities with the same name, When choosing by handle, Then only manageable destinations are offered, and an already-listed slide from either community is skipped', async () => {
  const rest = 'connpass.com/event/427/'
  const first = 'https://study.' + rest
  const second = 'https://second.' + rest
  await add({ meetingUrl: first })
  const previous = await add({
    communityId: 2,
    meetingUrl: second,
    slideUrl: slide.slideUrl + '-2',
  })
  const extra = { slideUrl: slide.slideUrl + '-3' }
  const tool = (await client.listTools()).tools.find(
    ({ name }) => name === 'get',
  )
  expect(tool?.description).toContain('@handle')
  const choice = await byPage(rest, extra)
  expect(choice.data).toMatchObject({
    error: 'choose_community',
    communities: [
      { id: 1, name: 'Study group', handle: 'study' },
      { id: 2, name: 'Study group', handle: 'second' },
    ],
  })
  expect((await byPage(rest, { communityId: 2 })).data).toEqual({
    alreadyListed: true,
  })
  expect((await byPage(rest, { communityId: 99 })).data.error).toBe(
    'not_community_admin',
  )
  expect(await list({ communityId: 2, meetingUrl: second })).toHaveLength(1)
  const gatheringUrl = TEST_ORIGIN + '/link/' + rest
  expect(
    (
      await callTool(client, 'get', {
        object: 'external_talk_listing',
        gatheringUrl,
      })
    ).data,
  ).toEqual(choice.data)
  expect(
    (
      await callTool(client, 'get', {
        object: 'external_talk_listing',
        gatheringUrl,
        communityId: 2,
      })
    ).data.talks,
  ).toEqual([expect.objectContaining({ listingId: previous.listingId })])
  expect(
    (
      await callTool(client, 'save', {
        object: 'external_talk_listing',
        gatheringUrl,
        communityId: 1,
        listingId: previous.listingId,
        changes: { title: 'Wrong community' },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateListing({
        gatheringUrl,
        communityId: 1,
        listingId: previous.listingId,
        expectedSlideUrl: slide.slideUrl + '-2',
        changes: { slideUrl: slide.slideUrl },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  const added = await byPage(rest, { communityId: 2, ...extra })
  expect(added.data.listingId).toEqual(expect.any(Number))
  expect(await list({ communityId: 2, meetingUrl: second })).toHaveLength(2)
  expect(await list({ meetingUrl: first })).toHaveLength(1)
  await remove(2, previous.listingId)
  await remove(2, added.data.listingId)
  expect((await byPage(rest, { communityId: 2, ...extra })).data.error).toBe(
    'not_community_admin',
  )
})

test('F46-AC26: Given a reader page URL, When it is invalid, missing, or has no manageable destination, Then the agent receives a reason', async () => {
  for (const gatheringUrl of [
    'bad',
    TEST_ORIGIN + '/manage',
    'https://other.example/link/connpass.com/event/426/',
    TEST_ORIGIN + '/link/%',
  ]) {
    expect((await byPage('', { gatheringUrl })).data.error).toBe(
      'invalid_gathering_url',
    )
  }
  expect(
    (
      await byPage('connpass.com/event/426/', {
        meetingUrl: meeting.meetingUrl,
      })
    ).isError,
  ).toBe(true)
  expect((await byPage('missing.example/nothing')).data.error).toBe(
    'gathering_not_found',
  )
  await seedPublic(database, 'foreign-talk', 101, 'Foreign event')
  await seedTalkLink(database, {
    deckId: 'foreign-talk',
    url: 'https://foreign.connpass.com/event/333/',
  })
  expect((await byPage('connpass.com/event/333/')).data.error).toBe(
    'not_community_admin',
  )
})

test('F46-AC26: Given a Luma ID linked to a named event, When the agent submits a noncanonical reader URL, Then it adds to the named gathering', async () => {
  const [calendar] = await db
    .insert(communityLinks)
    .values({
      community_id: 1,
      kind: 'luma',
      url: 'https://api.luma.com/ics/get?entity=calendar&id=cal-example',
      host: null,
      created_at: 100,
    })
    .returning({ id: communityLinks.id })
  const meetingUrl = 'https://luma.com/Tokyo-Meetup'
  await db
    .insert(communityFeedEvents)
    .values({ link_id: calendar.id, event_key: meetingUrl, added_at: 100 })
  await db.insert(lumaEventAliases).values({
    alias_key: 'https://luma.com/event/evt-AbC123',
    event_key: meetingUrl,
    added_at: 100,
  })
  await add({ meetingUrl })
  const added = await byPage('lu.ma/event/evt-AbC123', {
    slideUrl: 'https://slides.example/luma',
  })
  expect(added.data).toEqual({ listingId: expect.any(Number) })
  expect(await list({ meetingUrl })).toContainEqual(
    expect.objectContaining({ listingId: added.data.listingId }),
  )
})

test('F46-AC26: Given distinct gathered and event pages at bare and www hosts, When adding from the gathered page, Then the row uses its original gathering and community', async () => {
  const written = 'https://www.alias.example/conf/'
  await seedCommunity(database, {
    id: 24,
    handle: 'alias',
    links: ['https://www.alias.example/'],
  })
  await add({ communityId: 24, meetingUrl: written })
  await seedPublic(database, 'alias-event', 101, 'Separate event')
  await seedTalkLink(database, { deckId: 'alias-event', url: written })
  const fields = { slideUrl: 'https://slides.example/alias' }
  const gathered = await byPage('alias.example/conf', fields)
  const event = await byPage('www.alias.example/conf', fields)
  expect(gathered.data.listingId).toEqual(expect.any(Number))
  expect(event.data.listingId).toEqual(expect.any(Number))
  expect(event.data.listingId).not.toEqual(gathered.data.listingId)
  const gatheredUrl = TEST_ORIGIN + '/link/alias.example/conf'
  const eventUrl = TEST_ORIGIN + '/link/www.alias.example/conf'
  expect(
    (
      await callTool(client, 'get', {
        object: 'external_talk_listing',
        gatheringUrl: gatheredUrl,
      })
    ).data.talks,
  ).toEqual([
    expect.objectContaining({ slideUrl: slide.slideUrl }),
    expect.objectContaining({ listingId: gathered.data.listingId }),
  ])
  expect(
    (
      await callTool(client, 'get', {
        object: 'external_talk_listing',
        gatheringUrl: eventUrl,
      })
    ).data.talks,
  ).toEqual([expect.objectContaining({ listingId: event.data.listingId })])
  expect(
    (
      await callTool(client, 'save', {
        object: 'external_talk_listing',
        gatheringUrl: gatheredUrl,
        listingId: event.data.listingId,
        changes: { title: 'Wrong page' },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateListing({
        gatheringUrl: gatheredUrl,
        listingId: event.data.listingId,
        expectedSlideUrl: fields.slideUrl,
        changes: { slideUrl: slide.slideUrl },
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await callTool(client, 'save', {
        object: 'external_talk_listing',
        gatheringUrl: gatheredUrl,
        listingId: gathered.data.listingId,
        changes: { title: 'Gathered title' },
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await list({ communityId: 24, meetingUrl: written })).toEqual([
    expect.objectContaining({ listingId: event.data.listingId }),
  ])
})

test('F46-AC27: Given the agent handshake and tool list, When preparing an addition or correction, Then both direct it to verify titles at the source and skip unverifiable ones', async () => {
  const { tools } = await client.listTools()
  const save = tools.find((tool) => tool.name === 'save')
  for (const text of [client.getInstructions(), save?.description]) {
    expect(text).toMatch(/original distribution page/i)
    expect(text).toMatch(/skip|leave the row unchanged/i)
    expect(text).toMatch(/tell the author|report its URL to the author/i)
  }
})

test('F46-AC28: Given a reported row with a placeholder title, When the agent corrects it from the reader page, Then only its title changes', async () => {
  const meetingUrl = 'https://study.connpass.com/event/481/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/481/'
  const announcementUrl = 'https://speaker.example/posts/481'
  expect(
    (await add({ meetingUrl, announcementUrl: 'javascript:alert(1)' })).error,
  ).toBe('announcementUrl')
  const { listingId: id } = await add({
    meetingUrl,
    title: 'Sansan 登壇資料',
    announcementUrl,
  })
  await add({ meetingUrl, slideUrl: slide.slideUrl + '-second' })
  const title = '意思決定の構造を読み解く コードリーディング技法'
  expect(
    await saveExternalReport(
      database,
      { id: Number(id), pageUrl: meetingUrl },
      'bob',
      { reason: 'other', note: 'Keep this report' },
      100,
    ),
  ).toBe(true)
  const rows = () =>
    db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .orderBy(externalTalks.created_at, externalTalks.id)
  const before = await rows()
  const reports = () =>
    db
      .select()
      .from(externalTalkReports)
      .where(eq(externalTalkReports.talk_id, Number(id)))
  const beforeReports = await reports()
  const result = await callTool(client, 'get', {
    object: 'external_talk_listing',
    gatheringUrl,
  })
  expect(result.data.talks).toMatchObject([
    {
      listingId: id,
      title: 'Sansan 登壇資料',
      slideUrl: slide.slideUrl,
      announcementUrl,
    },
    { title: slide.title },
  ])
  const update = (title: string) =>
    callTool(client, 'save', {
      object: 'external_talk_listing',
      gatheringUrl,
      listingId: id,
      changes: { title },
    })
  for (const invalid of [' ', '😀'.repeat(101)])
    expect((await update(invalid)).data.error).toBe('title')
  expect((await update(title)).data).toEqual({ updated: true })
  expect(await rows()).toEqual([{ ...before[0], title }, before[1]])
  expect(await reports()).toEqual(beforeReports)
})

test('F46-AC29: Given a listed slide with a report, When an agent sets, replaces or explicitly clears its announcement, Then only the post link changes', async () => {
  const meetingUrl = 'https://study.connpass.com/event/489/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/489'
  const { listingId: id } = await add({ meetingUrl })
  const other = await add({ meetingUrl, slideUrl: slide.slideUrl + '-other' })
  const first = 'https://speaker.example/posts/1'
  const next = 'https://speaker.example/posts/2'
  expect(
    await saveExternalReport(
      database,
      { id: Number(id), pageUrl: meetingUrl },
      'bob',
      { reason: 'other', note: 'Keep me' },
      100,
    ),
  ).toBe(true)
  const rows = () =>
    db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .orderBy(externalTalks.id)
  const reports = () =>
    db
      .select()
      .from(externalTalkReports)
      .where(eq(externalTalkReports.talk_id, Number(id)))
  const before = await rows()
  const originalReports = await reports()
  const tool = 'save'
  const target = {
    object: 'external_talk_listing',
    gatheringUrl,
    listingId: id,
  }
  const update = (announcementUrl: string | null) =>
    callTool(client, tool, { ...target, changes: { announcementUrl } })
  expect((await update(first)).data).toEqual({ updated: true })
  expect((await callTool(client, tool, target)).isError).toBe(true)
  for (const invalid of [
    '',
    '   ',
    'relative-post',
    'javascript:alert(1)',
    'https://user:password@speaker.example/',
  ])
    expect((await update(invalid)).data.error).toBe('announcementUrl')
  expect(await rows()).toEqual([
    { ...before[0], presenter_post_url: first },
    before[1],
  ])
  for (const post of [next, next, null, null]) {
    expect((await update(post)).data).toEqual({ updated: true })
    expect(
      (
        await callTool(client, 'get', {
          object: 'external_talk_listing',
          gatheringUrl,
        })
      ).data.talks,
    ).toMatchObject([
      { listingId: id, announcementUrl: post },
      { listingId: other.listingId, announcementUrl: null },
    ])
    expect(await rows()).toEqual([
      { ...before[0], presenter_post_url: post },
      before[1],
    ])
    expect(await reports()).toEqual(originalReports)
  }
  await db
    .update(externalTalks)
    .set({ hidden_at: 100 })
    .where(eq(externalTalks.id, Number(id)))
  expect((await update(first)).data.error).toBe('unknown_external_talk')
})

test('F46-AC34: Given a reported slide, When its source and player are corrected, Then the public row keeps its ID, order and metadata and uses the new source', async () => {
  const meetingUrl = 'https://study.connpass.com/event/490/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/490'
  const announcementUrl = 'https://speaker.example/posts/490'
  const { listingId: id } = await add({ meetingUrl, announcementUrl })
  await add({ meetingUrl, slideUrl: 'https://slides.example/second' })
  expect(
    await saveExternalReport(
      database,
      { id: Number(id), pageUrl: meetingUrl },
      'bob',
      { reason: 'other', note: 'Keep the original report' },
      100,
    ),
  ).toBe(true)
  const rows = () =>
    db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.meeting_url, meetingUrl))
      .orderBy(externalTalks.id)
  const reports = () =>
    db
      .select()
      .from(externalTalkReports)
      .where(eq(externalTalkReports.talk_id, Number(id)))
  const before = await rows()
  const originalReports = await reports()
  const target = { gatheringUrl, listingId: id }
  const url = 'https://speakerdeck.com/speaker/corrected'
  const playerUrl =
    'https://speakerdeck.com/player/abcdef0123456789abcdef0123456789'
  expect(
    (
      await updateListing({
        ...target,
        expectedSlideUrl: slide.slideUrl,
        changes: { slideUrl: url, playerUrl },
      })
    ).data,
  ).toEqual({ updated: true })
  expect(
    (
      await updateListing({
        ...target,
        expectedSlideUrl: url,
        changes: { slideUrl: url },
      })
    ).data,
  ).toEqual({
    updated: true,
  })
  expect(await rows()).toEqual([
    { ...before[0], url, normalized_url: url, player_url: playerUrl },
    before[1],
  ])
  expect(
    (
      await callTool(client, 'get', {
        object: 'external_talk_listing',
        gatheringUrl,
      })
    ).data.talks,
  ).toMatchObject([
    { listingId: id, slideUrl: url, playerUrl, announcementUrl },
    { listingId: before[1].id },
  ])
  const readerPage = async (address: string) => {
    const response = await server.fetch(
      new Request(new URL(address, TEST_ORIGIN)),
      env,
    )
    expect(response.status).toBe(200)
    return response.text()
  }
  const html = await readerPage(gatheringUrl)
  expect(html).toContain(`href="${externalDocumentPath(url)}"`)
  expect(html).not.toContain(`href="${externalDocumentPath(slide.slideUrl)}"`)
  const viewer = await readerPage(externalDocumentPath(url))
  expect(viewer).toContain(`href="${url}"`)
  expect(viewer).toContain(`src="${playerUrl}"`)
  expect(viewer).not.toContain(slide.playerUrl)

  const next = url + '-third'
  expect(
    (
      await updateListing({
        ...target,
        expectedSlideUrl: url,
        changes: { slideUrl: next },
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await rows()).toEqual([
    { ...before[0], url: next, normalized_url: next, player_url: null },
    before[1],
  ])
  const docswell = 'http://docswell.com/s/author/ZPG341-talk'
  expect(
    (
      await updateListing({
        ...target,
        expectedSlideUrl: next,
        changes: { slideUrl: docswell },
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await readerPage(gatheringUrl)).toContain(
    `href="${externalDocumentPath(docswell)}"`,
  )
  const docswellPage = await readerPage(externalDocumentPath(docswell))
  expect(docswellPage).toContain(`href="${docswell}"`)
  expect(docswellPage).toContain(
    'src="https://www.docswell.com/slide/ZPG341/embed"',
  )
  expect(await reports()).toEqual(originalReports)
})

test('F46-AC34: Given a listed slide, When its URL correction is stale, invalid or duplicates another community’s slide, Then both rows keep their URLs and players', async () => {
  const meetingUrl = 'https://study.connpass.com/event/491/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/491'
  const { listingId: id } = await add({ meetingUrl })
  const duplicate = 'https://slides.example/taken'
  await add({
    communityId: 2,
    meetingUrl: 'https://second.connpass.com/event/491/',
    slideUrl: duplicate,
  })
  const target = { gatheringUrl, communityId: 1, listingId: id }
  const url = 'https://slides.example/verified'
  const fields = {
    ...target,
    expectedSlideUrl: slide.slideUrl,
    changes: { slideUrl: url },
  }
  const listed = (communityId: number) =>
    callTool(client, 'get', {
      object: 'external_talk_listing',
      gatheringUrl,
      communityId,
    })
  const original = (await listed(1)).data.talks
  const other = (await listed(2)).data.talks
  for (const missing of [
    { ...target, changes: { slideUrl: url } },
    { ...target, expectedSlideUrl: slide.slideUrl },
  ])
    expect((await updateListing(missing)).isError).toBe(true)
  for (const invalid of [
    { changes: { slideUrl: '' } },
    { changes: { slideUrl: 'relative.pdf' } },
    { changes: { slideUrl: 'https://user:password@slides.example/' } },
    { expectedSlideUrl: 'javascript:void(0)' },
  ])
    expect((await updateListing({ ...fields, ...invalid })).data.error).toBe(
      'slideUrl',
    )
  for (const invalid of [
    {
      slideUrl: slide.slideUrl,
      playerUrl:
        'http://speakerdeck.com/player/0123456789abcdef0123456789abcdef',
    },
    { slideUrl: slide.slideUrl, playerUrl: slide.playerUrl + '?page=2' },
    {
      slideUrl: slide.slideUrl,
      playerUrl: 'https://www.docswell.com/slide/ZPG341/embed',
    },
    { slideUrl: url, playerUrl: slide.playerUrl },
  ])
    expect(
      (await updateListing({ ...fields, changes: invalid })).data.error,
    ).toBe('unsupported_player_url')
  expect(
    (
      await updateListing({
        ...fields,
        expectedSlideUrl: slide.slideUrl.replace(
          'speakerdeck.com',
          'SPEAKERDECK.COM',
        ),
      })
    ).data.error,
  ).toBe('stale_external_talk')
  expect(
    (
      await updateListing({
        ...fields,
        changes: { slideUrl: duplicate + '#p2' },
      })
    ).data.error,
  ).toBe('duplicate')
  expect((await listed(1)).data.talks).toEqual(original)
  expect((await listed(2)).data.talks).toEqual(other)
})

test('F23-AC57: Given a published listing, When save edits multiple fields, Then all changes succeed together and remove is the only way to detach it', async () => {
  const meetingUrl = 'https://study.connpass.com/event/493/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/493'
  const { listingId } = await add({ meetingUrl })
  const target = { object: 'external_talk_listing', gatheringUrl, listingId }
  const before = await list({ meetingUrl })
  const slideUrl = 'https://slides.example/corrected'
  const changes = {
    title: 'Corrected',
    slideUrl,
    announcementUrl: 'https://speaker.example/corrected',
  }
  for (const args of [
    target,
    { ...target, deleted: true },
    { ...target, changes: {} },
    { ...target, changes: { deleted: true } },
    { ...target, changes: { title: 'Wrong', url: slideUrl } },
    { ...target, changes },
    { ...target, expectedSlideUrl: 'https://slides.example/stale', changes },
    {
      ...target,
      expectedSlideUrl: slide.slideUrl,
      changes: { ...changes, announcementUrl: 'relative' },
    },
  ]) {
    expect((await callTool(client, 'save', args)).isError).toBe(true)
    expect(await list({ meetingUrl })).toEqual(before)
  }
  expect(
    (
      await callTool(client, 'save', {
        ...target,
        expectedSlideUrl: slide.slideUrl,
        changes,
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await list({ meetingUrl })).toMatchObject([
    { listingId, ...changes, presenter: slide.presenter },
  ])
  expect(
    (
      await callTool(client, 'save', {
        ...target,
        changes: { announcementUrl: null },
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await list({ meetingUrl })).toMatchObject([
    { listingId, ...changes, announcementUrl: null },
  ])
  expect(
    (
      await callTool(client, 'remove', {
        ...target,
        changes: { title: 'Wrong' },
      })
    ).isError,
  ).toBe(true)
  expect((await callTool(client, 'remove', target)).data).toEqual({
    removed: true,
  })
  expect(await list({ meetingUrl })).toEqual([])
})

const listing = { object: 'external_talk_listing' } as const
const listed = {
  ...listing,
  gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
  listingId: 1,
}
const calls = [
  ['save', { ...listing, ...slide }],
  ['get', { ...listing, ...meeting }],
  ['save', { ...listed, changes: { title: 'Verified' } }],
  ['save', { ...listed, changes: { announcementUrl: null } }],
  ['remove', { ...listing, listingId: 1, communityId: 1 }],
  [
    'save',
    {
      ...listed,
      expectedSlideUrl: slide.slideUrl,
      changes: { slideUrl: 'https://slides.example/verified' },
    },
  ],
] as const
test('F46-AC23: Given a connection for a non-admin, When it tries the external tools, Then each gives an authorization reason', async () => {
  for (const [name, args] of calls)
    expect(
      (await callTool(client, name, { ...args, communityId: 99 })).data.error,
    ).toBe('not_community_admin')
})
test('F46-AC23 F46-AC24: Given a connection that granted only upload and export, When it calls the external tools, Then all require new consent and existing tools still work', async () => {
  await db.update(mcpGrants).set({ scope: 'slides:upload slides:export' })
  const challenge = {
    requiredScope: 'communities:external-talks slides:upload slides:export',
  }
  await expect(byPage('missing.example/nothing')).rejects.toMatchObject(
    challenge,
  )
  for (const [name, args] of calls)
    await expect(callTool(client, name, args)).rejects.toMatchObject(challenge)
  expect((await callTool(client, 'get', { object: 'slide' })).isError).toBe(
    false,
  )
})
