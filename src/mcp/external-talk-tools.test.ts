import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from 'wrangler'
import type { Client } from '@modelcontextprotocol/client'
import server from '../app/routes'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import {
  communityLinks,
  communityFeedEvents,
  externalTalkReports,
  externalTalks,
  lumaEventAliases,
  mcpGrants,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  TEST_ORIGIN,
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
  url: 'https://speakerdeck.com/speaker/intro',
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
  (await callTool(client, 'add_external_talk', { ...slide, ...fields })).data
const list = async (fields: Record<string, unknown> = {}) =>
  (await callTool(client, 'list_external_talks', { ...meeting, ...fields }))
    .data.talks
const remove = async (communityId: number, talkId: unknown) =>
  (await callTool(client, 'remove_external_talk', { communityId, talkId })).data
const updateUrl = (args: Record<string, unknown>) =>
  callTool(client, 'update_external_talk_url', args)

const byPage = (rest: string, fields: Record<string, unknown> = {}) =>
  callTool(client, 'add_external_talk', {
    gatheringUrl: TEST_ORIGIN + '/link/' + rest,
    url: slide.url,
    title: slide.title,
    ...fields,
  })

test('F46-AC23 F46-AC15: Given a community admin, When the agent adds, lists and removes an external slide, Then only the originating community can manage it', async () => {
  const { id } = await add()
  expect(id).toEqual(expect.any(Number))
  expect(await list()).toEqual([
    {
      id,
      url: slide.url,
      title: 'Intro',
      presenter: 'A',
      playerUrl: slide.playerUrl,
      presenterPostUrl: null,
    },
  ])
  expect(await list({ communityId: 2 })).toEqual([])
  expect((await remove(2, id)).error).toBe('unknown_external_talk')
  expect((await add({ url: slide.url + '#page' })).error).toBe('duplicate')
  expect(await remove(1, id)).toEqual({ removed: true })
  expect(await list()).toEqual([])
})

test('F46-AC23: Given a reported external slide, When its administrator removes it, Then the agent confirms removal', async () => {
  const { id } = await add({ url: 'https://slides.example/reported' })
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
  const { id } = await add({ url })
  await db
    .update(externalTalks)
    .set({ hidden_at: 100 })
    .where(eq(externalTalks.id, Number(id)))
  expect(await list()).toEqual([])
  expect(
    (await byPage('connpass.com/event/123/', { url, title: 'New title' })).data,
  ).toEqual({ alreadyListed: true })
  expect(
    (
      await callTool(client, 'update_external_talk_title', {
        gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
        talkId: id,
        title: 'Updated',
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateUrl({
        gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
        talkId: id,
        currentUrl: url,
        url: slide.url,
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
    const { id } = await add({ communityId, meetingUrl: original })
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
    expect(await list(args)).toEqual([expect.objectContaining({ id })])
    expect((await remove(communityId, id)).removed).toBe(true)
  },
)

test('F46-AC26: Given a reader page with one of 18 slides already listed, When an agent submits the list, Then it skips the existing slide and adds the other 17', async () => {
  const meetingUrl = 'https://study.connpass.com/event/426/'
  const urls = Array.from(
    { length: 18 },
    (_, i) => 'https://slides.example/series/' + i,
  )
  await add({ meetingUrl, url: urls[0], title: 'Original' })
  for (const [i, url] of urls.entries()) {
    const reply = await byPage('connpass.com/event/426/', {
      url: url + '#page',
    })
    expect(reply.isError).toBe(false)
    expect(reply.data).toEqual(
      i === 0 ? { alreadyListed: true } : { id: expect.any(Number) },
    )
  }
  const rows = await list({ meetingUrl })
  expect(rows).toHaveLength(18)
  expect(rows).toContainEqual(
    expect.objectContaining({ url: urls[0], title: 'Original' }),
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
    url: slide.url + '-2',
  })
  const extra = { url: slide.url + '-3' }
  const tool = (await client.listTools()).tools.find(
    ({ name }) => name === 'add_external_talk',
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
    (await callTool(client, 'list_external_talks', { gatheringUrl })).data,
  ).toEqual(choice.data)
  expect(
    (
      await callTool(client, 'list_external_talks', {
        gatheringUrl,
        communityId: 2,
      })
    ).data.talks,
  ).toEqual([expect.objectContaining({ id: previous.id })])
  expect(
    (
      await callTool(client, 'update_external_talk_title', {
        gatheringUrl,
        communityId: 1,
        talkId: previous.id,
        title: 'Wrong community',
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateUrl({
        gatheringUrl,
        communityId: 1,
        talkId: previous.id,
        currentUrl: slide.url + '-2',
        url: slide.url,
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  const added = await byPage(rest, { communityId: 2, ...extra })
  expect(added.data.id).toEqual(expect.any(Number))
  expect(await list({ communityId: 2, meetingUrl: second })).toHaveLength(2)
  expect(await list({ meetingUrl: first })).toHaveLength(1)
  await remove(2, previous.id)
  await remove(2, added.data.id)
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
    ).data.error,
  ).toBe('invalid_destination')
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
    url: 'https://slides.example/luma',
  })
  expect(added.data).toEqual({ id: expect.any(Number) })
  expect(await list({ meetingUrl })).toContainEqual(
    expect.objectContaining({ id: added.data.id }),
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
  const fields = { url: 'https://slides.example/alias' }
  const gathered = await byPage('alias.example/conf', fields)
  const event = await byPage('www.alias.example/conf', fields)
  expect(gathered.data.id).toEqual(expect.any(Number))
  expect(event.data.id).toEqual(expect.any(Number))
  expect(event.data.id).not.toEqual(gathered.data.id)
  const gatheredUrl = TEST_ORIGIN + '/link/alias.example/conf'
  const eventUrl = TEST_ORIGIN + '/link/www.alias.example/conf'
  expect(
    (
      await callTool(client, 'list_external_talks', {
        gatheringUrl: gatheredUrl,
      })
    ).data.talks,
  ).toEqual([
    expect.objectContaining({ url: slide.url }),
    expect.objectContaining({ id: gathered.data.id }),
  ])
  expect(
    (await callTool(client, 'list_external_talks', { gatheringUrl: eventUrl }))
      .data.talks,
  ).toEqual([expect.objectContaining({ id: event.data.id })])
  expect(
    (
      await callTool(client, 'update_external_talk_title', {
        gatheringUrl: gatheredUrl,
        talkId: event.data.id,
        title: 'Wrong page',
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await updateUrl({
        gatheringUrl: gatheredUrl,
        talkId: event.data.id,
        currentUrl: fields.url,
        url: slide.url,
      })
    ).data.error,
  ).toBe('unknown_external_talk')
  expect(
    (
      await callTool(client, 'update_external_talk_title', {
        gatheringUrl: gatheredUrl,
        talkId: gathered.data.id,
        title: 'Gathered title',
      })
    ).data,
  ).toEqual({ updated: true })
  expect(await list({ communityId: 24, meetingUrl: written })).toEqual([
    expect.objectContaining({ id: event.data.id }),
  ])
})

test('F46-AC27: Given the agent handshake and tool list, When preparing an addition or correction, Then both direct it to verify titles at the source and skip unverifiable ones', async () => {
  const { tools } = await client.listTools()
  const writing = ['add_external_talk', 'update_external_talk_title']
  const descriptions = writing.map(
    (name) => tools.find((tool) => tool.name === name)?.description,
  )
  for (const text of [client.getInstructions(), ...descriptions]) {
    expect(text).toMatch(/original distribution page/i)
    expect(text).toMatch(/skip|leave the row unchanged/i)
    expect(text).toMatch(/tell the author|report its URL to the author/i)
  }
})

test('F46-AC28: Given a reported row with a placeholder title, When the agent corrects it from the reader page, Then only its title changes', async () => {
  const meetingUrl = 'https://study.connpass.com/event/481/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/481/'
  const presenterPostUrl = 'https://speaker.example/posts/481'
  expect(
    (await add({ meetingUrl, presenterPostUrl: 'javascript:alert(1)' })).error,
  ).toBe('presenterPostUrl')
  const { id } = await add({
    meetingUrl,
    title: 'Sansan 登壇資料',
    presenterPostUrl,
  })
  await add({ meetingUrl, url: slide.url + '-second' })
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
  const result = await callTool(client, 'list_external_talks', { gatheringUrl })
  expect(result.data.talks).toMatchObject([
    { id, title: 'Sansan 登壇資料', url: slide.url, presenterPostUrl },
    { title: slide.title },
  ])
  const update = (title: string) =>
    callTool(client, 'update_external_talk_title', {
      gatheringUrl,
      talkId: id,
      title,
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
  const { id } = await add({ meetingUrl })
  const other = await add({ meetingUrl, url: slide.url + '-other' })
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
  const tool = 'update_external_talk_presenter_post_url'
  const target = { gatheringUrl, talkId: id }
  const update = (presenterPostUrl: string | null) =>
    callTool(client, tool, { ...target, presenterPostUrl })
  expect((await update(first)).data).toEqual({ updated: true })
  expect((await callTool(client, tool, target)).isError).toBe(true)
  for (const invalid of [
    '',
    '   ',
    'relative-post',
    'javascript:alert(1)',
    'https://user:password@speaker.example/',
  ])
    expect((await update(invalid)).data.error).toBe('presenterPostUrl')
  expect(await rows()).toEqual([
    { ...before[0], presenter_post_url: first },
    before[1],
  ])
  for (const post of [next, next, null, null]) {
    expect((await update(post)).data).toEqual({ updated: true })
    expect(
      (await callTool(client, 'list_external_talks', { gatheringUrl })).data
        .talks,
    ).toMatchObject([
      { id, presenterPostUrl: post },
      { id: other.id, presenterPostUrl: null },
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
  const presenterPostUrl = 'https://speaker.example/posts/490'
  const { id } = await add({ meetingUrl, presenterPostUrl })
  await add({ meetingUrl, url: 'https://slides.example/second' })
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
  const target = { gatheringUrl, talkId: id }
  const url = 'https://speakerdeck.com/speaker/corrected'
  const playerUrl =
    'https://speakerdeck.com/player/abcdef0123456789abcdef0123456789'
  expect(
    (await updateUrl({ ...target, currentUrl: slide.url, url, playerUrl }))
      .data,
  ).toEqual({ updated: true })
  expect((await updateUrl({ ...target, currentUrl: url, url })).data).toEqual({
    updated: true,
  })
  expect(await rows()).toEqual([
    { ...before[0], url, normalized_url: url, player_url: playerUrl },
    before[1],
  ])
  expect(
    (await callTool(client, 'list_external_talks', { gatheringUrl })).data
      .talks,
  ).toMatchObject([
    { id, url, playerUrl, presenterPostUrl },
    { id: before[1].id },
  ])
  const readerPage = async () => {
    const response = await server.fetch(new Request(gatheringUrl), env)
    expect(response.status).toBe(200)
    return response.text()
  }
  const html = await readerPage()
  expect(html).toContain(`href="${url}"`)
  expect(html).toContain(`data-external-player="${playerUrl}"`)
  expect(html).not.toContain(`href="${slide.url}"`)
  expect(html).not.toContain(slide.playerUrl)

  const next = url + '-third'
  expect(
    (await updateUrl({ ...target, currentUrl: url, url: next })).data,
  ).toEqual({ updated: true })
  expect(await rows()).toEqual([
    { ...before[0], url: next, normalized_url: next, player_url: null },
    before[1],
  ])
  const docswell = 'http://docswell.com/s/author/ZPG341-talk'
  expect(
    (await updateUrl({ ...target, currentUrl: next, url: docswell })).data,
  ).toEqual({ updated: true })
  const docswellPage = await readerPage()
  expect(docswellPage).toContain(`href="${docswell}"`)
  expect(docswellPage).toContain(
    'data-external-player="https://www.docswell.com/slide/ZPG341/embed"',
  )
  expect(await reports()).toEqual(originalReports)
})

test('F46-AC34: Given a listed slide, When its URL correction is stale, invalid or duplicates another community’s slide, Then both rows keep their URLs and players', async () => {
  const meetingUrl = 'https://study.connpass.com/event/491/'
  const gatheringUrl = TEST_ORIGIN + '/link/connpass.com/event/491'
  const { id } = await add({ meetingUrl })
  const duplicate = 'https://slides.example/taken'
  await add({
    communityId: 2,
    meetingUrl: 'https://second.connpass.com/event/491/',
    url: duplicate,
  })
  const target = { gatheringUrl, communityId: 1, talkId: id }
  const url = 'https://slides.example/verified'
  const fields = { ...target, currentUrl: slide.url, url }
  const listed = (communityId: number) =>
    callTool(client, 'list_external_talks', { gatheringUrl, communityId })
  const original = (await listed(1)).data.talks
  const other = (await listed(2)).data.talks
  for (const missing of [
    { ...target, url },
    { ...target, currentUrl: slide.url },
  ])
    expect((await updateUrl(missing)).isError).toBe(true)
  for (const invalid of [
    { url: '' },
    { url: 'relative.pdf' },
    { url: 'https://user:password@slides.example/' },
    { currentUrl: 'javascript:void(0)' },
  ])
    expect((await updateUrl({ ...fields, ...invalid })).data.error).toBe('url')
  for (const invalid of [
    {
      url: slide.url,
      playerUrl:
        'http://speakerdeck.com/player/0123456789abcdef0123456789abcdef',
    },
    { url: slide.url, playerUrl: slide.playerUrl + '?page=2' },
    {
      url: slide.url,
      playerUrl: 'https://www.docswell.com/slide/ZPG341/embed',
    },
    { url, playerUrl: slide.playerUrl },
  ])
    expect((await updateUrl({ ...fields, ...invalid })).data.error).toBe(
      'unsupported_player_url',
    )
  expect(
    (
      await updateUrl({
        ...fields,
        currentUrl: slide.url.replace('speakerdeck.com', 'SPEAKERDECK.COM'),
      })
    ).data.error,
  ).toBe('stale_external_talk')
  expect(
    (await updateUrl({ ...fields, url: duplicate + '#p2' })).data.error,
  ).toBe('duplicate')
  expect((await listed(1)).data.talks).toEqual(original)
  expect((await listed(2)).data.talks).toEqual(other)
})

const calls = [
  ['add_external_talk', slide],
  ['list_external_talks', meeting],
  [
    'update_external_talk_title',
    {
      gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
      talkId: 1,
      title: 'Verified',
    },
  ],
  [
    'update_external_talk_presenter_post_url',
    {
      gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
      talkId: 1,
      presenterPostUrl: null,
    },
  ],
  ['remove_external_talk', { talkId: 1, communityId: 1 }],
  [
    'update_external_talk_url',
    {
      gatheringUrl: TEST_ORIGIN + '/link/connpass.com/event/123/',
      talkId: 1,
      currentUrl: slide.url,
      url: 'https://slides.example/verified',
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
  expect((await callTool(client, 'list_slides')).isError).toBe(false)
})
