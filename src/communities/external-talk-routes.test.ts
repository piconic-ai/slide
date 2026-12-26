import { externalDocumentPath } from './external-document'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decodeHTML } from 'entities'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { withoutBfMarks } from '../site/test-bf-marks'
import { gatheringHead, gatheringSlides } from '../links/test-gathering-page'
import {
  decks,
  externalTalks,
  communityAdmins,
  communityModerators,
  communityFeedEvents,
  communityLinks,
} from '../db/schema'
import { block } from '../blocks/store'
import { followCommunity } from './follow-store'
import { mute } from '../mutes/store'
import {
  addExternalTalk,
  removeExternalTalk,
  updateExternalTalk,
} from './external-talk-store'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = testEnv(platform.env)
const path = '/communities/1/external-talks/new'
const meetingUrl = 'https://team.connpass.com/event/123/'
const fields = {
  meetingUrl,
  url: 'http://talk.example/talk',
  title: '<Talk>',
  presenter: '<Presenter>',
}
let owner = '',
  bob = ''
beforeAll(() => applyMigrations(database))
beforeEach(async () => {
  await resetCommunities(database)
  owner = await signIn(env)
  bob = await signIn(env, 'bob', { id: '2' })
  await seedCommunity(database, {
    id: 1,
    handle: 'team',
    links: ['https://team.connpass.com/'],
  })
})
afterAll(() => platform.dispose())

const get = (url: string, cookie = owner) =>
  server.fetch(
    new Request(TEST_ORIGIN + url, { headers: { Cookie: cookie } }),
    env,
  )
const post = (
  over: Partial<typeof fields> & {
    fromGathered?: string
    presenterPostUrl?: string
  } = {},
  cookie = owner,
) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, Cookie: cookie },
      body: new URLSearchParams({ ...fields, ...over }),
    }),
    env,
  )

const change = (path: string, fields: Record<string, string>, cookie: string) =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, Cookie: cookie },
      body: new URLSearchParams(fields),
    }),
    env,
  )

test('Given a moderator for one community, When curating its listings and then losing the role, Then only the assigned community is editable and the slides remain', async () => {
  await seedCommunity(database, {
    id: 2,
    handle: 'other',
    links: ['https://other.example/'],
  })
  await db
    .insert(communityModerators)
    .values({ community_id: 1, user_id: '2', added_at: 1 })
  expect((await get('/@team/edit', bob)).status).toBe(404)
  expect((await get('/communities/2/external-talks/new', bob)).status).toBe(404)
  expect((await post({}, owner)).status).toBe(303)
  const row = (await db.select().from(externalTalks).get())!
  const edit = `/communities/1/external-talks/${row.id}/edit`
  for (const surface of ['/@team', '/link/connpass.com/event/123']) {
    const html = await (await get(surface, bob)).text()
    expect(html).toContain(path)
    expect(html).toContain(edit)
    expect(html).not.toContain('href="/@team/edit"')
  }
  expect(
    (await post({ url: 'https://speaker.example/second' }, bob)).status,
  ).toBe(303)
  expect(
    (await change(edit, { ...fields, title: 'Corrected' }, bob)).status,
  ).toBe(303)
  const remove = edit.replace('/edit', '/remove')
  expect((await change(remove, {}, bob)).status).toBe(303)
  await db.delete(communityModerators)
  expect((await post({}, bob)).status).toBe(404)
  const remaining = (await db.select().from(externalTalks).get())!
  expect(
    (
      await change(
        `/communities/1/external-talks/${remaining.id}/remove`,
        {},
        bob,
      )
    ).status,
  ).toBe(404)
  expect(await (await get('/@team', bob)).text()).not.toContain(path)
  expect(remaining.url).toBe('https://speaker.example/second')
})

test('F46-AC29: Given an external slide and its presenter’s post, When an admin adds, edits or clears the post, Then the reader’s link follows the saved value and old forms preserve it', async () => {
  const first = 'https://social.example/@speaker/1'
  const next = 'http://speaker.example/notice'
  const page = externalDocumentPath(fields.url)
  const label = '発表者の投稿を見る ↗'
  expect(
    (await post({ presenterPostUrl: 'https://name:pw@example.org/post' }))
      .status,
  ).toBe(400)
  expect((await post({ presenterPostUrl: first })).status).toBe(303)
  const row = (await db.select().from(externalTalks).get())!
  const edit = `/communities/1/external-talks/${row.id}/edit`
  expect(await (await get(edit)).text()).toContain(`value="${first}"`)
  for (const surface of [page, '/@team']) {
    const html = await (await get(surface, '')).text()
    const link = html.match(
      /<a\b[^>]*href="https:\/\/social\.example\/@speaker\/1"[^>]*>[\s\S]*?<\/a>/u,
    )?.[0]
    expect(link).toContain(surface === page ? '発表者の投稿 ↗' : label)
    expect(link).toContain('data-link-check')
    expect(link).toContain('nofollow ugc')
  }
  expect((await change(edit, fields, owner)).status).toBe(303)
  expect(
    (
      await change(
        edit,
        { ...fields, presenterPostUrl: 'javascript:alert(1)' },
        owner,
      )
    ).status,
  ).toBe(400)
  expect(await (await get(page)).text()).toContain(first)
  expect(
    (await change(edit, { ...fields, presenterPostUrl: next }, owner)).status,
  ).toBe(303)
  expect(await (await get(page)).text()).toContain(next)
  expect(
    (await change(edit, { ...fields, presenterPostUrl: '' }, owner)).status,
  ).toBe(303)
  expect(await (await get(page)).text()).not.toContain(next)
})

test('F46-AC9 F46-AC6 F46-AC18: Given a slide added by another administrator, When correcting its URL, title and presenter, Then both listings show the corrections without fetching the slide', async () => {
  await post()
  const row = (await db.select().from(externalTalks).get())!
  const edit = `/communities/1/external-talks/${row.id}/edit`
  await db
    .insert(communityAdmins)
    .values({ community_id: 1, user_id: '2', added_at: 100 })
  expect(await (await get('/@team', bob)).text()).toContain(
    `href="${edit}?returnTo=%2F%40team"`,
  )
  const form = await get(edit, bob)
  expect(form.status).toBe(200)
  expect(await form.text()).toContain('value="&lt;Talk&gt;"')
  for (const [field, value, reason] of [
    ['title', ' ', '題名は必須です。100 文字以内で入れてください。'],
    [
      'title',
      '学'.repeat(101),
      '題名は必須です。100 文字以内で入れてください。',
    ],
    ['presenter', '人'.repeat(51), '発表者名は 50 文字以内で入れてください。'],
  ]) {
    const result = await change(edit, { ...fields, [field]: value }, bob)
    expect(result.status).toBe(400)
    const html = await result.text()
    const input = html.match(
      new RegExp(`<input[^>]*name="${field}"[^>]*>`, 'u'),
    )?.[0]
    expect(input).toContain('aria-invalid="true"')
    expect(input).toContain(`aria-describedby="talk-${field}-error"`)
    expect(html.match(/aria-invalid="true"/gu)).toHaveLength(1)
    const below = html.split(input!)[1].split('</div>')[0]
    expect(below).toContain(`id="talk-${field}-error"`)
    expect(below).toContain('role="alert"')
    expect(below).toContain(reason)
  }
  expect(await db.select().from(externalTalks).get()).toEqual(row)
  const title = '📖'.repeat(96) + '<&>'
  const fetch = vi.spyOn(globalThis, 'fetch')
  try {
    const updated = await change(
      edit,
      {
        title: ' ' + title,
        presenter: ' <Speaker> ',
        url: 'https://other.example/',
      },
      bob,
    )
    expect(updated.status).toBe(303)
    expect(updated.headers.get('location')).toBe('/@team')
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
  expect(await db.select().from(externalTalks).get()).toEqual({
    ...row,
    url: 'https://other.example/',
    normalized_url: 'https://other.example/',
    title,
    presenter: '<Speaker>',
  })
  for (const path of ['/@team', '/link/connpass.com/event/123']) {
    const html = await (await get(path, '')).text()
    expect(html).toContain('&lt;&amp;&gt;')
    if (path === '/@team') {
      expect(html).toContain('&lt;Speaker&gt;')
      expect(html).toContain('href="https://other.example/"')
    } else expect(html).toContain('href="/view/other.example/"')
    expect(html).not.toContain(fields.url)
    expect(html).not.toContain(edit)
  }
  const removed = await change(edit.replace('/edit', '/remove'), {}, bob)
  expect(removed.status).toBe(303)
  expect(removed.headers.get('location')).toBe('/@team')
  expect((await get('/link/connpass.com/event/123', '')).status).toBe(404)
  expect((await get(edit, bob)).status).toBe(404)
})

test('F46-AC5 F46-AC7 F46-AC9: Given two listed slides, When an edit submits an invalid or already listed URL, Then the form explains the error and neither listing changes', async () => {
  await post()
  const other = 'https://slides.example/other'
  await post({ url: other })
  const rows = await db.select().from(externalTalks).orderBy(externalTalks.id)
  const edit = `/communities/1/external-talks/${rows[0]!.id}/edit`
  for (const [url, status, reason] of [
    ['', 400, 'HTTP'],
    ['https://person:pass@slides.example/other', 400, 'HTTP'],
    [
      other + '?utm_source=event',
      409,
      'このスライドはこの回にすでにあります。',
    ],
  ] as const) {
    const refused = await change(
      edit,
      { ...fields, url, title: 'Attempted correction' },
      owner,
    )
    expect(refused.status).toBe(status)
    const form = await refused.text()
    expect(form).toContain(reason)
    expect(form).toContain('value="Attempted correction"')
    expect(form).toContain(`value="${url}"`)
  }
  expect(
    await db.select().from(externalTalks).orderBy(externalTalks.id),
  ).toEqual(rows)
})

test('F46-AC9 F46-AC14: Given two open edit forms, When a second save uses the old URL, Then the first correction remains intact', async () => {
  await post()
  const row = (await db.select().from(externalTalks).get())!
  const edit = `/communities/1/external-talks/${row.id}/edit?returnTo=%2F%40team`
  const openForm = async () => {
    const form = await (await get(edit)).text()
    const original = form.match(/name="originalUrl"[^>]*value="([^"]+)"/u)
    return { ...fields, originalUrl: decodeHTML(original![1]) }
  }
  const first = await openForm()
  const second = await openForm()
  const url = 'https://speakerdeck.com/author/corrected'
  expect((await change(edit, { ...first, url }, owner)).status).toBe(303)
  const stale = await change(
    edit,
    { ...second, title: 'From an older tab' },
    owner,
  )
  expect(stale.status).toBe(409)
  expect(await stale.text()).toContain('role="alert"')
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    id: row.id,
    title: fields.title,
    url,
    player_url: null,
  })
  const legacy = await change(
    edit,
    {
      title: 'Old player',
      embedCode:
        '<iframe src="https://speakerdeck.com/player/0123456789abcdef0123456789abcdef"></iframe>',
    },
    owner,
  )
  expect(legacy.status).toBe(409)
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    url,
    player_url: null,
  })
  const fresh = await openForm()
  expect(fresh.originalUrl).toBe(url)
  expect(
    (await change(edit, { ...fresh, url, title: 'Corrected title' }, owner))
      .status,
  ).toBe(303)
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    id: row.id,
    title: 'Corrected title',
    url,
    player_url: null,
  })
})

test('F46-AC2 F46-AC9: Given communities sharing a meeting, When a visitor or another community administrator tries to manage the slide, Then only the originating community can change it', async () => {
  await post()
  await seedCommunity(database, {
    id: 2,
    handle: 'other',
    creator: '2',
    links: ['https://other.connpass.com/'],
  })
  await seedPublic(database, 'public', 100, 'Public slide')
  await seedTalkLink(database, {
    deckId: 'public',
    url: 'https://other.connpass.com/event/123/',
  })
  const row = (await db.select().from(externalTalks).get())!
  const other = await (await get('/@other', bob)).text()
  expect(other).toContain('&lt;Talk&gt;')
  expect(other).not.toContain(`external-talks/${row.id}/edit`)
  for (const [community, cookie] of [
    ['1', ''],
    ['1', bob],
    ['2', bob],
  ]) {
    const path = `/communities/${community}/external-talks/${row.id}`
    expect((await get(path + '/edit', cookie)).status).toBe(404)
    expect(
      (
        await change(
          path + '/edit',
          { title: 'Changed', presenter: '' },
          cookie,
        )
      ).status,
    ).toBe(404)
    expect((await change(path + '/remove', {}, cookie)).status).toBe(404)
  }
  for (const communityId of [1, 2]) {
    const target = { communityId, talkId: row.id, userId: '2' }
    expect(
      await updateExternalTalk(
        database,
        { ...target, pageUrl: meetingUrl, url: row.url },
        { title: 'Changed', presenter: '', url: row.url },
        null,
      ),
    ).toBe('notFound')
    expect(await removeExternalTalk(database, target)).toBe(false)
  }
  expect(await db.select().from(externalTalks).get()).toEqual(row)
})

test('F46-AC1: Given a public gathering in a community, When its administrator opens the links tab or gathering, Then both lead to the form and it saves the talk', async () => {
  await seedPublic(database, 'deck', 100, 'Talk')
  await seedTalkLink(database, { deckId: 'deck', url: meetingUrl })
  expect(await (await get('/@team')).text()).toContain(path)
  expect(await (await get('/link/connpass.com/event/123')).text()).toContain(
    path + '?meetingUrl=' + encodeURIComponent(meetingUrl),
  )
  expect(
    await (
      await get(path + '?meetingUrl=' + encodeURIComponent(meetingUrl))
    ).text(),
  ).toContain(`value="${meetingUrl}"`)
  const saved = await post()
  expect(saved.status).toBe(303)
  const next = saved.headers.get('location')
  expect(next).toBe(
    path + '?added=1&meetingUrl=' + encodeURIComponent(meetingUrl),
  )
  expect(await (await get(next!)).text()).toContain(
    '外部のスライドを追加しました。',
  )
  expect(await (await get(next + '&lang=en')).text()).toContain(
    'External slide added.',
  )
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    community_id: 1,
    meeting_url: meetingUrl,
    gather_key: 'https://connpass.com/event/123',
    url: fields.url,
    title: fields.title,
    presenter: fields.presenter,
  })
})

test('F46-AC2: Given a visitor or a non-admin, When opening either entry, the form or submitting it, Then no add action is available', async () => {
  await seedPublic(database, 'deck', 100, 'Talk')
  await seedTalkLink(database, { deckId: 'deck', url: meetingUrl })
  expect((await get(path)).status).toBe(200)
  for (const cookie of ['', bob]) {
    expect(await (await get('/@team', cookie)).text()).not.toContain(path)
    expect(
      await (await get('/link/connpass.com/event/123', cookie)).text(),
    ).not.toContain(path)
    expect((await get(path, cookie)).status).toBe(404)
    expect((await post({}, cookie)).status).toBe(404)
  }
  expect(await db.select().from(externalTalks)).toHaveLength(0)
})

/** The slides of the page of a gathering that a community listed. */
const externalCovers = (html: string) =>
  gatheringSlides(html).filter(({ cover }) =>
    cover?.includes('/external-talk/'),
  )

test('F46-AC1 F46-AC10: Given a gathered page and a separate event at its oldest link, When adding the same slide from each page, Then each row belongs to the page where the administrator started', async () => {
  const written = 'https://www.group.example/conf'
  await db.insert(communityLinks).values({
    community_id: 1,
    kind: 'web',
    url: 'https://www.group.example/',
    host: 'www.group.example',
    created_at: 101,
  })
  await seedPublic(database, 'article', 100, 'Article')
  await seedTalkLink(database, {
    deckId: 'article',
    url: written,
    kind: 'article',
  })
  await seedPublic(database, 'event', 101, 'Event')
  await seedTalkLink(database, { deckId: 'event', url: written, kind: 'event' })

  const keys = ['https://group.example/conf', written]
  for (const key of keys) {
    const page = await get('/link/' + key.slice('https://'.length))
    expect(page.status).toBe(200)
    const formPath = (await page.text()).match(
      /href="([^"]*external-talks\/new\?meetingUrl=[^"]+)"/u,
    )?.[1]
    expect(formPath).toBeDefined()
    const form = await get(decodeHTML(formPath!))
    const html = await form.text()
    const action = decodeHTML(
      html.match(
        /<form[^>]*method="post"[^>]*action="([^"]+external-talks\/new[^"]*)"/u,
      )![1],
    )
    const meeting = html.match(/name="meetingUrl"[^>]*value="([^"]+)"/u)?.[1]
    expect(meeting).toBeDefined()
    const data = { ...fields, meetingUrl: meeting!, title: 'Title for ' + key }
    const rejected = await change(action, { ...data, title: '' }, owner)
    expect(rejected.status).toBe(400)
    expect(decodeHTML(await rejected.text())).toContain(`action="${action}"`)
    const added = await change(action, data, owner)
    expect(added.status).toBe(303)
    expect(added.headers.get('location')).toBe(
      '/link/' + key.slice('https://'.length),
    )
    const saved = await db
      .select({ key: externalTalks.gather_key })
      .from(externalTalks)
      .orderBy(externalTalks.id)
    expect(saved.at(-1)?.key).toBe(key)
  }
  for (const key of keys) {
    const html = await (
      await get('/link/' + key.slice('https://'.length), '')
    ).text()
    expect(html).toContain('Title for ' + key)
    expect(externalCovers(html)).toHaveLength(1)
  }
  await database.exec(
    "UPDATE decks SET public_deployment_id=NULL WHERE id='event'",
  )
  const eventPage = await get('/link/www.group.example/conf')
  expect(eventPage.status).toBe(200)
  const eventHtml = await eventPage.text()
  expect(eventHtml).toContain('Title for ' + written)
  expect(eventHtml).not.toContain('Title for https://group.example/conf')
  expect(eventHtml).not.toContain('>Article<')
  expect((await post({ meetingUrl: written })).status).toBe(409)
})

test('F46-AC3 F46-AC18: Given a matching gathering with no slides, When its administrator adds the first talk, Then it is saved without fetching its URL', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch')
  try {
    expect((await post()).status).toBe(303)
    expect(fetch).not.toHaveBeenCalled()
    expect(await db.select().from(externalTalks).get()).toMatchObject({
      title: fields.title,
    })
  } finally {
    fetch.mockRestore()
  }
})

test('F46-AC1 F45-AC58: Given a gathering in two communities, When their administrator opens the gathering, Then both add forms are named and linked, left of the way to the source', async () => {
  await seedCommunity(database, {
    id: 2,
    handle: 'other',
    links: ['https://other.connpass.com/'],
  })
  await seedPublic(database, 'first', 100, 'First')
  await seedPublic(database, 'second', 101, 'Second')
  await seedTalkLink(database, { deckId: 'first', url: meetingUrl })
  await seedTalkLink(database, {
    deckId: 'second',
    url: 'https://other.connpass.com/event/123/',
  })
  const html = await (await get('/link/connpass.com/event/123')).text()
  expect(gatheringHead(html).ways).toMatchObject([
    ...[
      [1, 'team'],
      [2, 'other'],
    ].map(([id, name]) => ({
      text: `＋スライドを足す (${name})`,
      href: expect.stringContaining(
        `/communities/${id}/external-talks/new?meetingUrl=`,
      ),
    })),
    { text: 'リンク先を見る ↗' },
  ])
})

test('F46-AC3: Given a Luma calendar and no hosted slides, When the meeting is in its feed, Then the administrator can add a talk', async () => {
  const [link] = await db
    .insert(communityLinks)
    .values({
      community_id: 1,
      kind: 'luma',
      url: 'https://api.luma.com/ics/get?entity=calendar&id=cal-example',
      host: null,
      created_at: 100,
    })
    .returning()
  await db.insert(communityFeedEvents).values({
    link_id: link!.id,
    event_key: 'https://luma.com/demo',
    added_at: 100,
  })
  expect((await post({ meetingUrl: 'https://lu.ma/demo' })).status).toBe(303)
})

test('F46-AC4 F46-AC6: Given an unrelated gathering and HTML punctuation, When submitted, Then the reason and entered text appear as text', async () => {
  const response = await post({
    meetingUrl: 'https://other.connpass.com/event/345/',
  })
  expect(response.status).toBe(400)
  const html = await response.text()
  expect(html).toContain('紐づけ用リンク')
  expect(html).toContain('&lt;Talk&gt;')
  expect(html).toContain('&lt;Presenter&gt;')
  expect(await db.select().from(externalTalks)).toHaveLength(0)
})

test('F46-AC5 F46-AC6: Given invalid form fields, When submitted, Then the form shows the reason and no row is saved', async () => {
  for (const [over, message] of [
    [{ url: 'ftp://talk.example/a' }, 'HTTP'],
    [{ url: 'https://name:pw@talk.example/a' }, 'HTTP'],
    [{ title: '' }, '題名は必須'],
    [{ title: 'あ'.repeat(101) }, '100 文字'],
    [{ presenter: '名'.repeat(51) }, '50 文字'],
  ] as const) {
    const result = await post(over)
    expect(result.status).toBe(400)
    expect(await result.text()).toContain(message)
  }
  expect(await db.select().from(externalTalks)).toHaveLength(0)
})

test('F46-AC7 F46-AC8: Given a duplicate URL or a full gathering, When submitted through the form, Then the administrator sees the reason', async () => {
  expect((await post()).status).toBe(303)
  expect(await (await post({ url: fields.url + '#two' })).text()).toContain(
    'すでに',
  )
  await database.exec(
    "INSERT INTO external_talks (community_id, gather_key, meeting_url, url, normalized_url, title, presenter, added_by, created_at) SELECT 1, 'https://connpass.com/event/123', 'https://team.connpass.com/event/123/', 'http://talk.example/' || n, 'https://talk.example/' || n, 'talk', '', 'admin', 100 FROM (WITH RECURSIVE ns(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM ns WHERE n < 99) SELECT n FROM ns)",
  )
  expect(
    await (await post({ url: 'https://talk.example/new' })).text(),
  ).toContain('100 本')
})

test('F46-AC10 F46-AC11 F46-AC18 F45-AC53 F45-AC58: Given hosted and external slides, When a reader opens the page, Then one list shows hosted then external covers in saved order with who spoke, the external ones alone with more actions, without fetching', async () => {
  await seedPublic(database, 'hosted', 100, 'Hosted slide')
  await seedTalkLink(database, { deckId: 'hosted', url: meetingUrl })
  expect(
    await (await get('/link/connpass.com/event/123', '')).text(),
  ).not.toContain('/covers/external-talk/')
  for (const title of ['First', 'Second', 'Earlier']) {
    expect(
      (await post({ title, url: 'https://slides.example/' + title })).status,
    ).toBe(303)
  }
  await db.update(externalTalks).set({ created_at: 100 })
  await db
    .update(externalTalks)
    .set({ created_at: 50 })
    .where(eq(externalTalks.title, 'Earlier'))
  const fetch = vi.spyOn(globalThis, 'fetch')
  try {
    for (const cookie of ['', owner]) {
      const html = await (
        await get('/link/connpass.com/event/123', cookie)
      ).text()
      const external = (title: string) => ({
        name: title,
        href: '/view/slides.example/' + title,
        cover: expect.stringMatching(
          /^\/covers\/small\/480\/external-talk\/\d+$/u,
        ),
        by: { name: '<Presenter>', href: null },
        menu: expect.arrayContaining([
          expect.objectContaining({ text: '通報する' }),
        ]),
      })
      expect(gatheringSlides(html)).toMatchObject([
        {
          name: 'Hosted slide',
          href: '/@owner/hosted',
          cover: expect.stringMatching(/^\/covers\/small\/480\/[^/]+\.webp$/u),
          by: { name: 'owner', href: '/@owner' },
          menu: null,
        },
        external('Earlier'),
        external('First'),
        external('Second'),
      ])
      expect(html).toContain('referrerpolicy="no-referrer"')
    }
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
})

test.each(['unlink', 'delete'])(
  'F46-AC20: Given two communities sharing an event, When %s removes the adding community’s match, Then only its own row disappears for readers and admins',
  async (change) => {
    await seedCommunity(database, {
      id: 2,
      handle: 'second',
      links: ['https://second.connpass.com/'],
    })
    await seedPublic(database, 'hosted', 100, 'Hosted slide')
    const secondMeeting = 'https://second.connpass.com/event/123/'
    await seedTalkLink(database, { deckId: 'hosted', url: secondMeeting })
    expect((await post()).status).toBe(303)
    const second = await server.fetch(
      new Request(TEST_ORIGIN + '/communities/2/external-talks/new', {
        method: 'POST',
        headers: { Origin: TEST_ORIGIN, Cookie: owner },
        body: new URLSearchParams({
          ...fields,
          meetingUrl: secondMeeting,
          title: 'Other external slide',
          url: 'https://slides.example/other',
        }),
      }),
      env,
    )
    expect(second.status).toBe(303)
    const page = '/link/connpass.com/event/123'
    for (const tab of ['/@team', '/@second']) {
      const html = await (await get(tab, '')).text()
      expect(html).toContain('&lt;Talk&gt;')
      expect(html).toContain('Other external slide')
    }
    expect(await (await get(page, '')).text()).toContain('&lt;Talk&gt;')
    const ownRow = (await db
      .select()
      .from(externalTalks)
      .where(eq(externalTalks.community_id, 1))
      .get())!
    const edit = `/communities/1/external-talks/${ownRow.id}/edit`
    expect((await get(edit)).status).toBe(200)
    if (change === 'unlink')
      await db.delete(communityLinks).where(eq(communityLinks.community_id, 1))
    else {
      const deleted = await server.fetch(
        new Request(TEST_ORIGIN + '/communities/1/delete', {
          method: 'POST',
          headers: { Origin: TEST_ORIGIN, Cookie: owner },
          body: new URLSearchParams({ confirm: 'team' }),
        }),
        env,
      )
      expect(deleted.status).toBe(303)
    }
    expect((await get(edit)).status).toBe(404)
    const tab = await (await get('/@second', '')).text()
    expect(tab).toContain('Other external slide')
    expect(tab).not.toContain('&lt;Talk&gt;')
    for (const cookie of ['', owner]) {
      const html = await (await get(page, cookie)).text()
      expect(html).toContain('Hosted slide')
      expect(html).toContain('Other external slide')
      expect(externalCovers(html)).toHaveLength(1)
      expect(html).not.toContain('&lt;Talk&gt;')
    }
  },
)

test('F45-AC39 F45-AC40 F45-AC41 F45-AC42 F46-AC1 F46-AC11 F46-AC20: Given an external-only event, When public links and external rows change, Then the oldest remaining source and counts follow them until the page disappears', async () => {
  const page = '/link/connpass.com/event/123'
  expect((await get(page, '')).status).toBe(404)
  await seedCommunity(database, {
    id: 2,
    handle: 'second',
    links: ['https://second.connpass.com/'],
  })
  expect(
    (
      await post({
        meetingUrl: 'http://TEAM.connpass.com/event/0123/?utm_source=first',
      })
    ).status,
  ).toBe(303)
  const other = 'https://second.connpass.com/event/123/'
  const second = await server.fetch(
    new Request(TEST_ORIGIN + '/communities/2/external-talks/new', {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN, Cookie: owner },
      body: new URLSearchParams({
        ...fields,
        meetingUrl: other,
        url: 'https://slides.example/second',
        title: 'Second',
      }),
    }),
    env,
  )
  expect(second.status).toBe(303)
  const open = async (source: string, hosted: number, external: number) => {
    const res = await get(page, '')
    expect(res.status).toBe(200)
    const html = withoutBfMarks((await res.text()).replace(/\s+/gu, ' '))
    expect(html).toContain('href="' + source + '" rel="noopener nofollow ugc"')
    expect(gatheringSlides(html)).toHaveLength(hosted + external)
    expect(externalCovers(html)).toHaveLength(external)
    return html
  }
  expect(await open(meetingUrl, 0, 2)).toContain('href="/@team"')
  const adminPage = await (await get(page)).text()
  expect(adminPage).toContain(
    '/communities/2/external-talks/new?meetingUrl=' + encodeURIComponent(other),
  )
  const hostedUrl = 'https://public.connpass.com/event/123/'
  await seedPublic(database, 'hosted', 100, 'Hosted deck')
  await seedTalkLink(database, { deckId: 'hosted', url: hostedUrl })
  expect(await open(hostedUrl, 1, 2)).toContain('Hosted deck')
  await database.exec(
    "UPDATE decks SET public_deployment_id = NULL WHERE id = 'hosted'",
  )
  expect(await open(meetingUrl, 0, 2)).not.toContain('Hosted deck')
  const rows = await db.select().from(externalTalks).orderBy(externalTalks.id)
  const remove = (row: (typeof rows)[number]) =>
    change(
      `/communities/${row.community_id}/external-talks/${row.id}/remove`,
      {},
      owner,
    )
  expect((await remove(rows[0])).status).toBe(303)
  expect(await open(other, 0, 1)).toContain('Second')
  expect((await remove(rows[1])).status).toBe(303)
  const missing = await get(page, '')
  expect(missing.status).toBe(404)
  expect(await missing.text()).toContain('この URL の集まりは、まだありません')
})

test('F45-AC44 F45-AC39 F45-AC42 F46-AC1 F46-AC10: Given a single author at the canonical host and an external slide from www, When their gathered page opens, Then it lists both and uses the public link first', async () => {
  const written = 'https://www.group.example/conf/?utm_source=group'
  const hosted = 'https://group.example/conf?utm_source=public'
  await db.insert(communityLinks).values({
    community_id: 1,
    kind: 'web',
    url: 'https://www.group.example/',
    host: 'www.group.example',
    created_at: 101,
  })
  await seedPublic(database, 'article', 100, 'One hosted deck')
  await seedTalkLink(database, {
    deckId: 'article',
    url: hosted,
    kind: 'article',
  })
  const page = '/link/group.example/conf'
  const viewerLinks = async () =>
    (await (await get('/@owner/article', '')).text()).match(
      /<section class="related-links"[\s\S]*?<\/section>/u,
    )?.[0]
  expect((await get(page, '')).status).toBe(404)
  expect(await viewerLinks()).not.toContain('href="' + page + '"')
  expect((await post({ meetingUrl: written })).status).toBe(303)
  expect(await viewerLinks()).toContain('href="' + page + '"')
  const mixed = await get(page, '')
  expect(mixed.status).toBe(200)
  const html = await mixed.text()
  expect(html).toContain('One hosted deck')
  expect(html).toContain('&lt;Talk&gt;')
  expect(html).toContain('href="https://group.example/conf"')
  await database.exec("DELETE FROM related_links WHERE deck_id='article'")
  const external = await get(page)
  expect(external.status).toBe(200)
  const alone = await external.text()
  expect(alone).toContain('href="https://www.group.example/conf/"')
  const entry =
    path + '?meetingUrl=' + encodeURIComponent(written) + '&from=gathered'
  expect(alone).toContain(entry.replace('&from=', '&amp;from='))
  const form = await (
    await get(entry + '&returnTo=' + encodeURIComponent(page))
  ).text()
  expect(form).toContain('name="fromGathered" value="' + written + '"')
  // The www address now has its own event. The submitted form still adds to
  // the page it was opened on and saves the group's actual written address.
  await seedPublic(database, 'event', 101, 'Different www event')
  await seedTalkLink(database, { deckId: 'event', url: written, kind: 'event' })
  const over = {
    meetingUrl: written,
    fromGathered: written,
    title: 'From the gathered page',
    url: 'https://slides.example/second',
  }
  const action = decodeHTML(
    form.match(
      /<form[^>]*method="post"[^>]*action="([^"]+external-talks\/new[^"]*)"/u,
    )![1],
  )
  const saved = await change(action, { ...fields, ...over }, owner)
  expect(saved.status).toBe(303)
  expect(saved.headers.get('location')).toBe(page)
  expect(await (await get(page, '')).text()).toContain(over.title)
  expect(
    await (await get('/link/www.group.example/conf', '')).text(),
  ).not.toContain(over.title)
  await db
    .delete(communityLinks)
    .where(eq(communityLinks.host, 'www.group.example'))
  expect(
    (await post({ ...over, url: 'https://slides.example/third' })).status,
  ).toBe(400)
})

test('F45-AC39 F45-AC42: Given a normal gathering with only external slides, When a draft links to its canonical address as an event, Then the public source stays the first written meeting URL', async () => {
  await db.insert(communityLinks).values({
    community_id: 1,
    kind: 'web',
    url: 'https://group.example/',
    host: 'group.example',
    created_at: 101,
  })
  const source = 'http://group.example/conf/#schedule'
  expect((await post({ meetingUrl: source })).status).toBe(303)
  const publicSource = async () => {
    const page = await get('/link/group.example/conf', '')
    expect(page.status).toBe(200)
    return (await page.text()).match(
      /href="([^"]+)"\s+rel="noopener nofollow ugc"/u,
    )?.[1]
  }
  expect(await publicSource()).toBe(source)
  await seedDeck(database, 'draft')
  await seedTalkLink(database, {
    deckId: 'draft',
    url: 'https://group.example/conf',
    kind: 'event',
    title: 'Unpublished meeting',
  })
  expect(await publicSource()).toBe(source)
})

test('F30-AC75: Given mixed and external-only meetings, When their community opens, Then the earliest valid material orders each meeting and only hosted slides are counted', async () => {
  await seedPublic(database, 'hosted', 300, 'Hosted deck')
  await seedTalkLink(database, { deckId: 'hosted', url: meetingUrl })
  const other = 'https://team.connpass.com/event/456/'
  for (const [index, meeting] of [meetingUrl, meetingUrl, other].entries()) {
    const url = 'https://external.example/' + index
    expect((await post({ meetingUrl: meeting, url })).status).toBe(303)
    await db
      .update(externalTalks)
      .set({ created_at: [100, 400, 200][index] })
      .where(eq(externalTalks.url, url))
  }
  const sections = async () =>
    (await (await get('/@team', '')).text())
      .replace(/\s+/gu, ' ')
      .split('<section class="community-event">')
      .slice(1)
  const mixed = await sections()
  expect(mixed).toHaveLength(2)
  expect(mixed[0]).toMatch(
    /href="\/link\/connpass.com\/event\/456".*external.example\/2/u,
  )
  expect(mixed[1]).toMatch(
    /href="\/link\/connpass.com\/event\/123".*Hosted deck/u,
  )
  await db
    .update(externalTalks)
    .set({ url: 'bad URL' })
    .where(eq(externalTalks.created_at, 100))
  const afterInvalid = (await sections())[0]
  expect(afterInvalid).toContain('href="/link/connpass.com/event/123"')
  expect(
    afterInvalid.match(/src="\/covers\/external-talk\/\d+"/gu),
  ).toHaveLength(1)
  expect(afterInvalid).not.toContain('bad URL')
  await db
    .update(externalTalks)
    .set({ url: 'also invalid' })
    .where(eq(externalTalks.created_at, 200))
  expect(await sections()).toHaveLength(1)
})

test('F30-AC75 F44-AC37 F44-AC38 F46-AC51 F46-AC18 F46-AC20: Given mixed and external-only meetings, When the links tab opens, Then it orders meetings by their earliest material and external slides only appear under the matching meetings and on their posters', async () => {
  expect(
    await followCommunity(database, { userId: '2', communityId: 1, now: 50 }),
  ).toBe(true)
  await seedPublic(database, 'hosted', 300, 'Hosted deck')
  await seedTalkLink(database, {
    deckId: 'hosted',
    url: meetingUrl,
    title: 'Mixed meeting',
  })
  const otherMeeting = 'https://team.connpass.com/event/456/'
  const titles = ['First external', 'Second external', 'Only external']
  for (const [index, title] of titles.entries()) {
    expect(
      (
        await post({
          meetingUrl: index === 2 ? otherMeeting : meetingUrl,
          url: 'https://external.example/' + index,
          title,
        })
      ).status,
    ).toBe(303)
    await db
      .update(externalTalks)
      .set({ created_at: [100, 400, 200][index] })
      .where(eq(externalTalks.title, title))
  }
  const fetch = vi.spyOn(globalThis, 'fetch')
  try {
    const response = await get('/@team', '')
    expect(response.status).toBe(200)
    const html = (await response.text()).replace(/\s+/gu, ' ')
    expect(html).toContain('リンク <span class="count">2</span>')
    expect(html).toContain('スライド <span class="count">1</span>')
    const sections = html.split('<section class="community-event">').slice(1)
    expect(sections).toHaveLength(2)
    expect(sections[0]).toContain('href="/link/connpass.com/event/456"')
    expect(sections[0].match(/class="deck-card"/gu)).toHaveLength(1)
    expect(sections[0]).toContain('Only external')
    expect(sections[1].match(/class="deck-card"/gu)).toHaveLength(3)
    expect(sections[1].match(/<ul class="deck-grid"/gu)).toHaveLength(1)
    expect(sections[1]).toMatch(/Hosted deck.*First external.*Second external/u)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    fetch.mockRestore()
  }
  // On the top page they stand on the poster of a gathering of two or more.
  const home = await (await get('/', bob)).text()
  expect(titles.map((title) => home.includes(title))).toEqual([
    true,
    true,
    false,
  ])
  for (const path of [
    '/@team/slides',
    '/api/public/slides',
    '/@owner',
    '/notifications',
  ]) {
    const response = await get(path, bob)
    expect(response.status, path).toBe(200)
    const body = await response.text()
    for (const title of titles) expect(body, path).not.toContain(title)
  }
  await db.delete(communityLinks).where(eq(communityLinks.community_id, 1))
  const unlinked = await (await get('/@team')).text()
  expect(unlinked).toContain('まだリンクはありません。')
  for (const title of titles) expect(unlinked).not.toContain(title)
})

test.each(['mute', 'block'])(
  'F30-AC38 F30-AC75: Given an external slide at a shared meeting, When a reader uses %s on the only local presenter, Then only its card and count change and both meetings keep their order',
  async (action) => {
    await seedCommunity(database, {
      id: 2,
      handle: 'second',
      links: ['https://second.connpass.com/'],
    })
    await seedPublic(database, 'hosted', 100, 'Hosted slide')
    await seedTalkLink(database, {
      deckId: 'hosted',
      url: 'https://second.connpass.com/event/123/',
    })
    for (const meeting of [
      { communityId: 1, meetingUrl, now: 300 },
      {
        communityId: 2,
        meetingUrl: 'https://second.connpass.com/event/456/',
        now: 200,
      },
    ]) {
      expect(
        (
          await addExternalTalk(database, {
            ...fields,
            ...meeting,
            addedBy: '722500',
            playerUrl: null,
          })
        ).kind,
      ).toBe('added')
    }
    const order = (html: string) =>
      [
        ...html.matchAll(/<h2><a href="\/link\/connpass.com\/event\/(\d+)"/gu),
      ].map((match) => match[1])
    const expectedOrder = ['456', '123']
    expect(order(await (await get('/@second', '')).text())).toEqual(
      expectedOrder,
    )
    if (action === 'mute')
      await mute(database, { muter: '2', muted: '722500', now: 230 })
    else await block(database, { blocker: '2', blocked: '722500', now: 230 })
    const html = await (await get('/@second', bob)).text()
    expect(html).not.toContain('Hosted slide')
    expect(html).toContain('スライド <span class="count">0</span>')
    expect(order(html)).toEqual(expectedOrder)
    expect(html.match(/aria-label="&lt;Talk&gt;"/gu)).toHaveLength(2)
    expect(html).not.toContain('community-event-count')
    await db.delete(externalTalks)
    expect(await (await get('/@second', bob)).text()).toContain(
      'まだリンクはありません。',
    )
  },
)

test.each([
  { path: '/conf', external: 'added after publication', unpublished: false },
  { path: '/conf', external: 'added after publication', unpublished: true },
  { path: '/conf', external: 'removed after publication', unpublished: false },
  { path: '/', external: 'added before publication', unpublished: false },
  { path: '/', external: 'added after publication', unpublished: true },
])(
  'F30-AC75 F45-AC10: Given event and article links at $path with external slides $external and unpublished=$unpublished, When a reader opens the community, Then the meeting heading matches its link page',
  async ({ path, external, unpublished }) => {
    const url = 'https://group.example' + path
    await db.insert(communityLinks).values({
      community_id: 1,
      kind: 'web',
      url: 'https://group.example/',
      host: 'group.example',
      created_at: 1,
    })
    const addExternal = async () =>
      expect((await post({ meetingUrl: url })).status).toBe(303)
    if (external === 'added before publication') await addExternal()
    await seedPublic(database, 'event-deck', 100, 'Event deck')
    await seedTalkLink(database, {
      deckId: 'event-deck',
      url,
      kind: 'event',
      title: 'Conference event',
    })
    await seedPublic(database, 'article-deck', 200, 'Article deck')
    await seedTalkLink(database, {
      deckId: 'article-deck',
      url,
      kind: 'article',
      title: 'New article',
    })
    if (external !== 'added before publication') await addExternal()
    if (external === 'removed after publication') await db.delete(externalTalks)
    if (unpublished) {
      await database.exec("UPDATE events SET name='Old event title'")
      await database.exec('UPDATE decks SET public_deployment_id=NULL')
    }
    const tab = await (await get('/@team', '')).text()
    const entry = tab.match(/<h2><a href="([^"]+)">([^<]+)<\/a><\/h2>/u)
    expect(entry?.[1]).toMatch(/^\/link\/group\.example/u)
    const response = await get(entry![1], '')
    const page =
      response.status === 301
        ? await (await get(response.headers.get('location')!, '')).text()
        : await response.text()
    const { heading } = gatheringHead(page)
    expect(heading).toBe(
      unpublished ? 'group.example ' + url : 'Conference event',
    )
    expect(entry?.[2]).toBe(heading)
  },
)

test.each(['gathering', 'community'] as const)(
  'F46-AC19 F46-AC33: Given a root event with slides retained by the %s membership, When following the full list or a report link, Then every slide remains accessible until its source community loses the meeting',
  async (entry) => {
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
    const removed = entry === 'gathering' ? www : bare
    for (const title of ['Alpha', 'Bravo', 'Charlie', 'Delta'])
      expect(
        (
          await post({
            meetingUrl: removed,
            title,
            url: 'https://slides.example/' + title,
          })
        ).status,
      ).toBe(303)
    const row = (await db.select().from(externalTalks).get())!
    if (entry === 'community') {
      await seedPublic(database, 'www-article', 99, 'Community article')
      await seedTalkLink(database, {
        deckId: 'www-article',
        url: www,
        kind: 'article',
      })
    }
    await seedPublic(database, 'bare-root', 100, 'Bare root talk')
    await seedTalkLink(database, { deckId: 'bare-root', url: bare })
    await db.delete(communityLinks).where(eq(communityLinks.url, removed))
    const path = '/reports/external/' + row.id
    const gathering = '/link/group.example'
    const tab = '/@team'
    const full = await (await get(gathering, bob)).text()
    expect(full).toContain('/view/slides.example/Delta')
    expect(full).toContain(`href="${path}"`)
    const preview = await (await get(tab, bob)).text()
    expect(preview).toContain(`href="${gathering}">ほか 1 本`)
    expect(preview).toContain(`href="${path}"`)
    expect(preview).not.toContain('https://slides.example/Delta')
    expect.soft((await get(path, bob)).status).toBe(200)
    expect
      .soft((await change(path, { reason: 'rights' }, bob)).status)
      .toBe(303)
    expect
      .soft(await (await get(path + '?result=received', bob)).text())
      .toContain(`href="${gathering}"`)
    await db.delete(communityLinks).where(eq(communityLinks.community_id, 1))
    await seedCommunity(database, {
      id: 2,
      handle: 'other',
      creator: '2',
      links: [bare, www],
    })
    for (const source of [tab, gathering, '/@other'])
      expect(await (await get(source, bob)).text()).not.toContain(
        `href="${path}"`,
      )
    expect((await get(path, bob)).status).toBe(404)
    expect((await change(path, { reason: 'rights' }, bob)).status).toBe(404)
  },
)

test('F46-AC14 F46-AC15: Given a saved Speaker Deck player, When the admin edits the listing, Then it stays with the original slide only', async () => {
  const url = 'https://speakerdeck.com/person/talk'
  const player =
    'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef'
  const saved = await addExternalTalk(database, {
    ...fields,
    url,
    playerUrl: player,
    communityId: 1,
    addedBy: OWNER_ID,
    now: 1,
  })
  if (saved.kind !== 'added') throw new Error(saved.kind)
  const edit = `/communities/1/external-talks/${saved.id}/edit`
  expect(
    (await change(edit, { title: 'Corrected title', presenter: 'A' }, owner))
      .status,
  ).toBe(303)
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    url,
    player_url: player,
  })
  const meeting = await get('/link/connpass.com/event/123', '')
  expect(meeting.headers.get('Content-Security-Policy')).not.toContain(
    'frame-src',
  )
  const community = await get('/@team', '')
  expect(community.headers.get('Content-Security-Policy')).not.toContain(
    'frame-src',
  )
  expect(await community.text()).toContain(
    `href="${externalDocumentPath(url)}"`,
  )
  const next = 'https://speakerdeck.com/person/updated'
  expect(
    (await change(edit, { ...fields, originalUrl: url, url: next }, owner))
      .status,
  ).toBe(303)
  expect(await db.select().from(externalTalks).get()).toMatchObject({
    url: next,
    player_url: null,
  })
})

test.each(['add', 'edit'] as const)(
  'F46-AC14: Given a Speaker Deck URL on the %s form, When the admin corrects an invalid title, Then the listing can be saved without an embed field',
  async (operation) => {
    const url = 'https://speakerdeck.com/person/talk'
    let form = path
    if (operation === 'edit') {
      await post({ url })
      const row = (await db.select().from(externalTalks).get())!
      form = `/communities/1/external-talks/${row.id}/edit`
    }
    expect(await (await get(form)).text()).not.toContain('name="embedCode"')
    const refused = await change(form, { ...fields, url, title: '' }, owner)
    expect(refused.status).toBe(400)
    const body = await refused.text()
    expect(body).toContain(`value="${url}"`)
    expect(body).not.toContain('name="embedCode"')
    expect((await change(form, { ...fields, url }, owner)).status).toBe(303)
    expect(await db.select().from(externalTalks).get()).toMatchObject({
      url,
      player_url: null,
    })
  },
)

test('F46-AC1: Given a return URL outside the gathering pages, When the slide is added, Then the browser returns to the local add form', async () => {
  const response = await change(
    path + '?returnTo=https://slides.example/',
    fields,
    owner,
  )
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(
    path + '?added=1&meetingUrl=' + encodeURIComponent(meetingUrl),
  )
})

test('F46-AC32 F46-AC33 F46-AC46: Given four listed slides, When using either list, Then the preview has three, the gathering has all four, and only the listing admin can edit or delete', async () => {
  const gathering = '/link/connpass.com/event/123'
  for (const title of ['One', 'Two', 'Three', 'Four'])
    expect(
      (await post({ title, url: 'https://slides.example/' + title })).status,
    ).toBe(303)
  const row = (await db
    .select()
    .from(externalTalks)
    .where(eq(externalTalks.title, 'Two'))
    .get())!
  const base = `/communities/1/external-talks/${row.id}`
  const preview = await (await get('/@team')).text()
  expect(preview).toContain('ほか 1 本')
  expect(preview).not.toContain('https://slides.example/Four')
  expect(preview).toContain(`href="${gathering}">ほか 1 本`)
  const all = await (await get(gathering)).text()
  for (const [html, source, size, item, covers] of [
    [all, gathering, 4, '<li class="timeline-card-body"', '/covers/small/480'],
    [preview, '/@team', 3, '<li class="deck-card">', '/covers'],
  ] as const) {
    const items = withoutBfMarks(html).split(item).slice(1)
    expect(items).toHaveLength(size)
    expect(html.split(`src="${covers}/external-talk/`)).toHaveLength(size + 1)
    const markup = items.find((part) =>
      part.includes('href="/view/slides.example/Two"'),
    )!
    const menu = markup.split('<details')[1].split('</details>')[0]
    for (const action of ['edit', 'remove'])
      expect(menu).toContain(
        `href="${base}/${action}?returnTo=${encodeURIComponent(source)}"`,
      )
    expect(markup).not.toContain('data-external-player=')
    for (const cookie of ['', bob]) {
      const visitor = await (await get(source, cookie)).text()
      expect(visitor).not.toContain(base + '/edit')
      expect(visitor).not.toContain(base + '/remove')
      expect(visitor).toContain('/reports/external/' + row.id)
    }
  }
  const from = '?returnTo=' + encodeURIComponent(gathering)
  expect((await get(base + '/remove' + from, bob)).status).toBe(404)
  const confirmation = await (await get(base + '/remove' + from)).text()
  expect(confirmation).toContain('「Two」')
  expect(confirmation).toContain('キャンセル')
  const invalid = await change(base + '/edit' + from, { title: '' }, owner)
  expect(invalid.status).toBe(400)
  expect(await invalid.text()).toContain(base + '/edit' + from)
  expect(
    (
      await change(base + '/edit' + from, { title: 'Corrected' }, owner)
    ).headers.get('Location'),
  ).toBe(gathering)
  expect(await (await get(gathering)).text()).toContain('Corrected')
  expect(
    (await change(base + '/remove' + from, {}, owner)).headers.get('Location'),
  ).toBe(gathering)
  const refreshed = await (await get('/@team')).text()
  expect(refreshed).toContain('https://slides.example/Four')
  expect(refreshed).not.toContain('ほか 1 本')
  expect(refreshed).not.toContain('Corrected')
})

test('F46-AC32: Given a gathering containing only one external slide, When the admin removes it, Then they return to the community', async () => {
  await post()
  const row = (await db.select().from(externalTalks).get())!
  const base = `/communities/1/external-talks/${row.id}`
  const from = '?returnTo=%2Flink%2Fconnpass.com%2Fevent%2F123'
  const edit = await (await get(base + '/edit' + from)).text()
  expect(edit).toContain(`href="${base}/remove${from}"`)
  expect(edit).not.toContain(`action="${base}/remove${from}"`)
  const removed = await change(base + '/remove' + from, {}, owner)
  expect(removed.status).toBe(303)
  expect(removed.headers.get('Location')).toBe('/@team')
  expect((await get('/link/connpass.com/event/123')).status).toBe(404)
})

test('F46-AC41: Given a public slide, an unpublished slide and an external URL, When the form asks for a preview, Then only the public slide is named, and the answer is not stored', async () => {
  await seedPublic(database, 'single', 200, 'Single')
  const endpoint = path + '/preview?url='
  const hosted = endpoint + encodeURIComponent(TEST_ORIGIN + '/@owner/single')
  const response = await get(hosted)
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ title: 'Single', author: 'owner' })
  expect(response.headers.get('Cache-Control')).toBe('no-store')

  await db
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, 'single'))
  expect((await get(hosted)).status).toBe(404)
  expect(
    (await get(endpoint + encodeURIComponent('https://example.org/external')))
      .status,
  ).toBe(404)
})

test('F46-AC41: Given a public deck by another author, When a manager links it by URL, Then both lists show it once and it disappears when unpublished', async () => {
  await seedPublic(database, 'curated-native', 200, 'Public deck', '2')
  const url = TEST_ORIGIN + '/@bob/curated-native/2'
  expect(
    (await post({ url, title: '', presenterPostUrl: 'invalid' })).status,
  ).toBe(303)
  const stored = (await db.select().from(externalTalks).get())!
  expect(stored.linked_deck_id).toBe('curated-native')
  expect(stored.presenter_post_url).toBeNull()
  expect(
    (await post({ url: TEST_ORIGIN + '/@bob/curated-native', title: '' }))
      .status,
  ).toBe(409)
  for (const surface of ['/@team', '/link/connpass.com/event/123']) {
    const body = await (await get(surface, '')).text()
    expect(body).toContain('/@bob/curated-native')
    expect(body).not.toContain('class="link-row external-talk-row"')
  }
  const listing = await (await get('/link/connpass.com/event/123')).text()
  expect(listing).toContain('/remove?')
  await db
    .update(decks)
    .set({ public_deployment_id: null })
    .where(eq(decks.id, 'curated-native'))
  expect((await post({ url, title: '' })).status).toBe(400)
  expect(await (await get('/@team', '')).text()).not.toContain(
    '/@bob/curated-native',
  )
  expect((await get('/link/connpass.com/event/123', '')).status).toBe(404)
})
