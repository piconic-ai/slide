import { createStickyNote, updateStickyNote } from '../sticky-notes/store'
import { markDeckDeleted } from '../decks/deletion-store'
import { setExternalPublication } from '../external-slides/publication-store'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import type { Client } from '@modelcontextprotocol/client'
import { z } from 'zod'
import server from '../app/routes'
import { autosaveArticle, keepArticle, readArticle } from '../articles/store'
import { decks, mcpGrants, suspensions } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  emailOf,
  INVITED_ID,
  TEST_ORIGIN,
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { hashToken } from './authorization'
import { exportAccount } from './export-api'
import {
  callTool,
  connectAgent,
  ERAS,
  mcpClient,
  type Tokens,
} from './test-connect'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = withInvited(testEnv(platform.env))
let aliceTokens: Tokens
let bobTokens: Tokens
let alice: Client
let bob: Client

beforeAll(async () => {
  await applyMigrations(database)
  const aliceCookie = await signIn(env, 'alice')
  const bobCookie = await signIn(env, 'bob', { id: INVITED_ID })
  aliceTokens = (await connectAgent(env, aliceCookie, 'Alice agent')).tokens
  bobTokens = (await connectAgent(env, bobCookie, 'Bob agent')).tokens
  alice = await mcpClient(env, aliceTokens.access_token)
  bob = await mcpClient(env, bobTokens.access_token)
  await seedPublic(database, 'keynote', 200, 'Alice’s <keynote>', OWNER_ID)
  await seedDeck(database, 'draft', OWNER_ID)
  await seedPublic(database, 'hidden', 100, 'Taken down', OWNER_ID)
  await db.update(decks).set({ hidden_at: 7 }).where(eq(decks.id, 'hidden'))
  await seedPublic(database, 'bobs', 100, 'BOB-TITLE', INVITED_ID)
})
beforeEach(() => db.delete(suspensions))
afterAll(async () => {
  await alice.close()
  await bob.close()
  await platform.dispose()
})

type Account = {
  account: {
    account: { handle: string; email: string }
    slides: { urlName: string }[]
    aiAgents: { name: string }[]
  }
  slides: {
    slide: string
    title: string | null
    state: string
    hiddenByOperator: boolean
  }[]
  next: string
}

test('F35-AC32: Given an author with public, draft and hidden slides, When the agent calls get for account, Then the account information and the list of all the slides come back, with the URL name, title and state of each', async () => {
  const { isError, data } = await callTool(alice, 'get', { object: 'account' })
  expect(isError).toBe(false)
  const answer = data as unknown as Account
  expect(answer.account.account).toMatchObject({
    handle: 'alice',
    email: emailOf('alice'),
  })
  expect(answer.account.aiAgents.map(({ name }) => name)).toEqual([
    'Alice agent',
  ])
  expect(
    [...answer.slides].sort((a, b) => a.slide.localeCompare(b.slide)),
  ).toEqual([
    { slide: 'draft', title: null, state: 'draft', hiddenByOperator: false },
    {
      slide: 'hidden',
      title: 'Taken down',
      state: 'public',
      hiddenByOperator: true,
    },
    {
      slide: 'keynote',
      title: 'Alice’s <keynote>',
      state: 'public',
      hiddenByOperator: false,
    },
  ])
  expect(answer.account.slides.map(({ urlName }) => urlName).sort()).toEqual(
    answer.slides.map(({ slide }) => slide).sort(),
  )
})

test('F35-AC12, F35-AC32, F47-AC10: Given an external slide, When its author exports before publication, after publication and withdrawal, and after deletion, Then every export follows its source and publication state', async () => {
  const slug = 'external-keynote'
  const title = 'Outside keynote'
  const canonical = TEST_ORIGIN + '/@alice/slides.example/keynote?track=one'
  await seedDeck(database, slug)
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title) VALUES (?,?,?,?)',
    )
    .bind(
      slug,
      'http://www.slides.example/keynote/?track=one',
      'https://slides.example/keynote?track=one',
      title,
    )
    .run()
  const cookie = await signIn(env, 'alice')
  const download = (path: string) =>
    server.fetch(
      new Request(TEST_ORIGIN + path, { headers: { Cookie: cookie } }),
      env,
    )
  const infoPath = '/my/slides/' + slug + '/export/slide.json'
  const accountPath = '/account/export/account.json'
  for (const [revision, state] of ['draft', 'public', 'draft'].entries()) {
    if (revision)
      await setExternalPublication(database, {
        deckId: slug,
        owner: OWNER_ID,
        revision: revision - 1,
        publish: state === 'public',
        now: 100 + revision,
      })
    const expected = { urlName: slug, title, state, shareUrl: canonical }
    const info = (await (await download(infoPath)).json()) as {
      slide: unknown
      versions: unknown[]
    }
    expect(info.slide).toMatchObject(expected)
    expect(info.versions).toEqual([])
    const exported = (await (await download(accountPath)).json()) as {
      slides: unknown[]
    }
    expect(exported.slides).toEqual(
      expect.arrayContaining([expect.objectContaining(expected)]),
    )
    const { data } = await callTool(alice, 'get', { object: 'account' })
    expect((data as unknown as Account).account.slides).toEqual(exported.slides)
    expect((data as unknown as Account).slides).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slide: slug, title, state }),
      ]),
    )
    expect(
      (await callTool(alice, 'get', { object: 'slide_files', slide: slug }))
        .data,
    ).toMatchObject({ versions: [], nextCursor: null })
  }
  await markDeckDeleted(database, {
    deckId: slug,
    ownerUserId: OWNER_ID,
    now: 104,
  })
  expect((await download(infoPath)).status).toBe(404)
  expect(await (await download(accountPath)).text()).not.toContain(slug)
  expect(
    JSON.stringify((await callTool(alice, 'get', { object: 'account' })).data),
  ).not.toContain(slug)
  expect(
    (await callTool(alice, 'get', { object: 'slide_files', slide: slug })).data
      .error,
  ).toBe('unknown_slide')
})

test('F35-AC32: Given an author who paused a slide, When the agent reads its account, Then the slide is listed as paused', async () => {
  await seedPublic(database, 'resting', 50, 'Resting', OWNER_ID)
  const [row] = await db
    .select({ id: decks.public_deployment_id })
    .from(decks)
    .where(eq(decks.id, 'resting'))
  await db
    .update(decks)
    .set({
      public_deployment_id: null,
      resume_deployment_id: row!.id,
      paused_at: 60,
    })
    .where(eq(decks.id, 'resting'))
  const { data } = await callTool(alice, 'get', { object: 'account' })
  expect(
    (data as unknown as Account).slides.find((s) => s.slide === 'resting'),
  ).toMatchObject({ state: 'paused' })
  // Put in the bin, it is no longer one of the author's slides.
  await db
    .update(decks)
    .set({ resume_deployment_id: null, deleted_at: 9 })
    .where(eq(decks.id, 'resting'))
  const after = await callTool(alice, 'get', { object: 'account' })
  expect(
    (after.data as unknown as Account).slides.map((s) => s.slide),
  ).not.toContain('resting')
})

test('F35-AC32, F35-AC35: Given two authors, When one calls get for account, Then nothing of the other author’s is in the answer, and no file content or address of a file is', async () => {
  const answer = JSON.stringify(
    (await callTool(alice, 'get', { object: 'account' })).data,
  )
  expect(answer).not.toContain('BOB-TITLE')
  expect(answer).not.toContain('bobs')
  expect(answer).not.toContain(emailOf('bob'))
  expect(answer).not.toContain('Bob agent')
  // Only the author’s own are there; no file leaves in this answer.
  expect(answer).not.toMatch(/"(url|sha256|path|objectKey)"/)
  const bobs = (await callTool(bob, 'get', { object: 'account' }))
    .data as unknown as Account
  expect(bobs.slides.map(({ slide }) => slide)).toEqual(['bobs'])
  expect(bobs.account.account.email).toBe(emailOf('bob'))
})

test.each(ERAS)(
  'F35-AC32: Given a client that opens with %o, When it calls get for account, Then it is answered the same',
  async (era) => {
    const client = await mcpClient(env, aliceTokens.access_token, era)
    const { isError, data } = await callTool(client, 'get', {
      object: 'account',
    })
    expect(isError).toBe(false)
    expect((data as unknown as Account).slides).toHaveLength(3)
    await client.close()
  },
)

test('F35-AC32: Given a person who has no account, When get with object "account" is run for them, Then it is refused as unknown_account and reads nothing', async () => {
  const answer = await exportAccount({ env, ownerUserId: 'nobody-at-all' })
  expect(answer.isError).toBe(true)
  expect(answer.structuredContent.error).toBe('unknown_account')
})

test('F23-AC47: Given a connection made before the export scope, When it calls get for account, Then it receives the scope challenge and the help URL', async () => {
  await db.update(mcpGrants).set({ scope: 'slides:upload' })
  await expect(
    callTool(alice, 'get', { object: 'account' }),
  ).rejects.toMatchObject({
    requiredScope: 'slides:export slides:upload',
    resourceMetadataUrl: {
      href: TEST_ORIGIN + '/.well-known/oauth-protected-resource/mcp',
    },
    errorDescription: `Allow the additional permission from your agent and retry. Help: ${TEST_ORIGIN}/help/agent/reconnect`,
  })
  await db.update(mcpGrants).set({ scope: 'slides:upload slides:export' })
  expect((await callTool(alice, 'get', { object: 'account' })).isError).toBe(
    false,
  )
})

test('F23-AC48: Given a connection made before the export scope, When it calls the tools that were there before, Then they answer as before', async () => {
  await db
    .update(mcpGrants)
    .set({ scope: 'slides:upload' })
    .where(
      eq(
        mcpGrants.access_token_hash,
        await hashToken(aliceTokens.access_token),
      ),
    )
  const listed = await callTool(alice, 'get', { object: 'slide' })
  expect(listed.isError).toBe(false)
  expect((listed.data.slides as unknown[]).length).toBe(3)
  expect(
    (await callTool(alice, 'get', { object: 'slide', slide: 'keynote' }))
      .isError,
  ).toBe(false)
  const article = await callTool(alice, 'get', {
    object: 'article',
    slide: 'keynote',
  })
  expect(article.isError).toBe(false)
  await db.update(mcpGrants).set({ scope: 'slides:upload slides:export' })
})

test('F23-AC49: Given a suspended author, When their connection calls get for account, Then it is refused as every tool is, and a connection that is also an old one is refused the same way', async () => {
  await db.insert(suspensions).values({
    user_id: OWNER_ID,
    reason: 'phishing',
    suspended_at: 1,
    suspended_by: 'operator',
  })
  const refused = await callTool(alice, 'get', { object: 'account' })
  expect(refused.isError).toBe(true)
  expect(refused.data.error).toBe('not_allowed')
  expect(JSON.stringify(refused.data)).not.toContain(emailOf('alice'))
  await db.update(mcpGrants).set({ scope: 'slides:upload' })
  expect((await callTool(alice, 'get', { object: 'account' })).data.error).toBe(
    'not_allowed',
  )
  await db.update(mcpGrants).set({ scope: 'slides:upload slides:export' })
})

test('F23-AC51: Given the tool list, When its names and descriptions are read, Then no tool returns a zip or reads another author’s slides', async () => {
  const { tools } = await alice.listTools()
  expect(
    tools.filter(({ name, description }) =>
      /returns? (?:a )?(?:zip|archive|bundle)|reads? (?:another|any) author/i.test(
        `${name} ${description}`,
      ),
    ),
  ).toEqual([])
  expect(tools.map(({ name }) => name).sort()).toEqual([
    'get',
    'remove',
    'save',
  ])
  // Every tool takes a slide of the connection's own author, by name.
  for (const tool of tools)
    expect(Object.keys(tool.inputSchema.properties ?? {})).not.toEqual(
      expect.arrayContaining(['handle']),
    )
  const exporter = tools.find(({ name }) => name === 'get')
  expect(exporter?.annotations?.readOnlyHint).toBe(true)
})

test('F35-AC42: Given a published article with a change the author has not published and a related link, When the agent reads an article, Then the text being edited, the text readers see and the links all come back; a slide without an article returns its links too', async () => {
  await seedDeck(database, 'with-article', OWNER_ID)
  await keepArticle(database, {
    deckId: 'with-article',
    body: 'PUBLISHED TEXT',
    status: 'published',
    citations: [],
    now: 1,
  })
  await autosaveArticle(database, {
    deckId: 'with-article',
    body: 'WORKING DRAFT',
    known: (await readArticle(database, 'with-article'))!.revision,
    now: 2,
  })
  await callTool(alice, 'save', {
    object: 'related_link',
    slide: 'with-article',
    url: 'https://example.com/video',
    kind: 'video',
    title: 'The video',
  })
  const { data } = await callTool(alice, 'get', {
    object: 'article',
    slide: 'with-article',
  })
  expect(data).toMatchObject({
    state: 'published_with_changes',
    body: 'WORKING DRAFT',
    publishedBody: 'PUBLISHED TEXT',
    relatedLinks: [
      {
        kind: 'video',
        url: 'https://example.com/video',
        title: 'The video',
        id: expect.any(String),
      },
    ],
  })
  await callTool(alice, 'save', {
    object: 'related_link',
    slide: 'draft',
    url: 'https://example.com/post',
  })
  const bare = await callTool(alice, 'get', {
    object: 'article',
    slide: 'draft',
  })
  expect(bare.data).toMatchObject({
    state: 'none',
    body: null,
    publishedBody: null,
    relatedLinks: [{ url: 'https://example.com/post' }],
  })
})

test('F35-AC42: Given another author’s slide, When get asks for it, Then it is unknown and no link or text of it comes back', async () => {
  const { isError, data } = await callTool(alice, 'get', {
    object: 'article',
    slide: 'bobs',
  })
  expect(isError).toBe(true)
  expect(data.error).toBe('unknown_slide')
})

test('F23-AC56: Given an export-only connection, When it exports a slide, Then it can list slides, download the file and read the article while writing still requires upload', async () => {
  const slide = 'bobs'
  const content = '<p>Bob’s slides</p>'
  const replacement = await callTool(bob, 'save', {
    object: 'slide',
    slide,
    files: [{ path: 'index.html', text: content }],
  })
  expect(replacement.isError).toBe(false)
  const article = { slide, body: 'Bob’s article' }
  expect(
    (await callTool(bob, 'save', { object: 'article', ...article })).isError,
  ).toBe(false)
  await db
    .update(mcpGrants)
    .set({ scope: 'slides:export' })
    .where(eq(mcpGrants.owner_user_id, INVITED_ID))

  expect(
    (await callTool(bob, 'get', { object: 'account' })).data.slides,
  ).toContainEqual(expect.objectContaining({ slide }))
  expect(
    (await callTool(bob, 'get', { object: 'slide' })).data.slides,
  ).toContainEqual(expect.objectContaining({ slide }))
  const listed = await callTool(bob, 'get', { object: 'slide_files', slide })
  const preparedFile = z
    .array(
      z.object({
        role: z.string(),
        files: z.array(z.object({ url: z.string() })).optional(),
      }),
    )
    .parse(listed.data.versions)
    .find(({ role }) => role === 'prepared')?.files?.[0]
  if (!preparedFile) throw new Error('Expected the prepared slide file')
  const download = await server.fetch(new Request(preparedFile.url), env)
  expect(await download.text()).toBe(content)
  expect(
    (await callTool(bob, 'get', { object: 'article', slide })).data.body,
  ).toBe(article.body)
  await expect(
    callTool(bob, 'save', { object: 'article', ...article }),
  ).rejects.toHaveProperty('requiredScope', 'slides:upload slides:export')
})

test('F48-AC80, F48-AC132, F48-AC133, F48-AC134: Given two readers, When one exports notes, Then account includes their memo and sticky_notes follows slide availability', async () => {
  const deck = {
    deckId: 'keynote',
    slug: 'keynote',
    title: 'Snapshot',
    authorHandle: 'alice',
  }
  const input = { note: 'My memo', color: 'red', page: 2 } as const
  await createStickyNote(database, {
    id: 'reader',
    userId: INVITED_ID,
    deck,
    input,
    now: 10,
  })
  await createStickyNote(database, {
    id: 'author',
    userId: OWNER_ID,
    deck,
    input: { ...input, note: 'Other memo' },
    now: 10,
  })
  await createStickyNote(database, {
    id: 'later-key',
    userId: OWNER_ID,
    deck,
    now: 9,
    input: { ...input, page: 3, note: 'Another private memo' },
  })
  const cookie = await signIn(env, 'bob', { id: INVITED_ID })
  const { tokens } = await connectAgent(
    env,
    cookie,
    'Export notes',
    'slides:export',
  )
  const client = await mcpClient(env, tokens.access_token)
  let publicVersion: string | null = null
  const payload = { object: 'sticky_notes' }
  try {
    const account = async () =>
      (await callTool(client, 'get', { object: 'account' })).data.account
    expect(await account()).toMatchObject({
      stickyNotes: [{ note: 'My memo', url: TEST_ORIGIN + '/@alice/keynote' }],
    })
    const read = async (extra = {}) =>
      (await callTool(client, 'get', { ...payload, ...extra })).data
    expect(await read({ marked: true })).toMatchObject({ stickyNotes: [] })
    await updateStickyNote(database, {
      id: 'reader',
      userId: INVITED_ID,
      patch: { marked: true },
      now: 11,
    })
    expect(await read({ marked: true, words: '@ALICE' })).toMatchObject({
      stickyNotes: [
        {
          note: 'My memo',
          marked: true,
          page: 2,
          readable: true,
          url: TEST_ORIGIN + '/@alice/keynote/2',
          updatedAt: new Date(10000).toISOString(),
        },
      ],
      nextCursor: null,
    })
    const otherCursor = btoa(
      JSON.stringify({ createdAt: 10, id: 'author' }),
    ).replace(/=+$/, '')
    expect(await read({ cursor: otherCursor })).toMatchObject({
      stickyNotes: [{ note: 'My memo' }],
    })
    expect(await read({ marked: true, words: 'absent' })).toMatchObject({
      stickyNotes: [],
    })
    await db.update(decks).set({ hidden_at: 12 }).where(eq(decks.id, 'keynote'))
    expect(await account()).toMatchObject({
      stickyNotes: [{ note: 'My memo', url: null }],
    })
    expect(await read()).toMatchObject({
      stickyNotes: [
        {
          note: 'My memo',
          readable: false,
          url: null,
        },
      ],
    })
    expect(await read({ words: 'keynote' })).toMatchObject({ stickyNotes: [] })
    // A deck in the bin keeps no public version (a CHECK constraint), so the
    // version is set aside here and put back in the finally block.
    const [published] = await db
      .select({ id: decks.public_deployment_id })
      .from(decks)
      .where(eq(decks.id, 'keynote'))
    publicVersion = published?.id ?? null
    await db
      .update(decks)
      .set({
        hidden_at: null,
        deleted_at: 13,
        public_deployment_id: null,
        resume_deployment_id: null,
      })
      .where(eq(decks.id, 'keynote'))
    expect(await account()).toMatchObject({
      stickyNotes: [{ note: 'My memo', url: null }],
    })
    expect(await read()).toMatchObject({
      stickyNotes: [
        {
          note: 'My memo',
          readable: false,
          url: null,
        },
      ],
    })
    await db.insert(suspensions).values({
      user_id: INVITED_ID,
      suspended_at: 15,
      suspended_by: 'operator',
      reason: 'phishing',
    })
    expect(await read()).toMatchObject({ error: 'not_allowed' })
    await db.delete(suspensions).where(eq(suspensions.user_id, INVITED_ID))
    expect(await read()).toMatchObject({ stickyNotes: [{ note: 'My memo' }] })
    const grant = eq(
      mcpGrants.access_token_hash,
      await hashToken(tokens.access_token),
    )
    await db.update(mcpGrants).set({ scope: 'slides:upload' }).where(grant)
    await expect(read()).rejects.toMatchObject({
      requiredScope: 'slides:export slides:upload',
    })
    expect(
      await db.select({ scope: mcpGrants.scope }).from(mcpGrants).where(grant),
    ).toEqual([{ scope: 'slides:upload' }])
  } finally {
    await db
      .update(decks)
      .set({
        deleted_at: null,
        hidden_at: null,
        ...(publicVersion ? { public_deployment_id: publicVersion } : {}),
      })
      .where(eq(decks.id, 'keynote'))
    await client.close()
  }
})

test('F48-AC83: Given 55 matching notes in the same second, When the client follows nextCursor, Then both pages contain every matching memo once', async () => {
  const deck = {
    deckId: 'keynote',
    slug: 'keynote',
    title: 'Snapshot',
    authorHandle: 'alice',
  }
  const expected = Array.from(
    { length: 55 },
    (_, n) => 'batch-' + String(n).padStart(2, '0'),
  )
  for (const [n, note] of expected.entries()) {
    await createStickyNote(database, {
      deck,
      id: note,
      userId: INVITED_ID,
      now: 10,
      input: { page: n + 100, color: 'red', note },
    })
    await updateStickyNote(database, {
      id: note,
      userId: INVITED_ID,
      patch: { marked: true },
      now: 11,
    })
  }
  const payload = { object: 'sticky_notes', marked: true, words: 'BATCH-' }
  const page = z.object({
    stickyNotes: z.array(z.object({ note: z.string() })),
    nextCursor: z.string().nullable(),
  })
  const first = page.parse((await callTool(bob, 'get', payload)).data)
  expect(first.stickyNotes).toHaveLength(50)
  expect(first.nextCursor).toEqual(expect.any(String))
  const second = page.parse(
    (await callTool(bob, 'get', { ...payload, cursor: first.nextCursor })).data,
  )
  expect(second.nextCursor).toBeNull()
  expect(
    [...first.stickyNotes, ...second.stickyNotes].map((row) => row.note),
  ).toEqual(expected)
})

test('F48-AC83: Given a malformed cursor, When requesting sticky notes, Then the tool returns invalid_cursor', async () => {
  const result = await callTool(bob, 'get', {
    object: 'sticky_notes',
    cursor: '!',
  })
  expect(result.isError).toBe(true)
  expect(result.data.error).toBe('invalid_cursor')
})
