import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decodeHTML } from 'entities'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import type { Client } from '@modelcontextprotocol/client'
import server from '../app/routes'
import {
  accounts,
  authorshipDisputes,
  decks,
  deployments,
  uploadFiles,
} from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  keepInvited,
  invite,
  emailOf,
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'
import { MAX_ARGUMENT_BYTES } from './files'
import { callTool, connectAgent, mcpClient } from './test-connect'

const sourceFetch = vi.hoisted(() =>
  vi.fn(
    async () => new Response(null, { headers: { 'X-Frame-Options': 'DENY' } }),
  ),
)
/** What a read of a source page gives; nothing leaves the test. */
const pageRead = vi.hoisted(() =>
  vi.fn(
    async (): Promise<{
      image: null
      title: string | null
      description: string | null
      descriptions: readonly string[]
    } | null> => null,
  ),
)
vi.mock('../communities/external-oembed-client', async (original) => {
  const client =
    await original<typeof import('../communities/external-oembed-client')>()
  return {
    ...client,
    discoverFrameRefusal: (
      source: string,
      parent: string,
      own: readonly string[],
    ) =>
      client.discoverFrameRefusal(source, parent, own, {
        addresses: async () => ['1.1.1.1'],
        fetch: sourceFetch,
      }),
    discoverExternalPage: pageRead,
  }
})

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = {
  ...withInvited(testEnv(platform.env)),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const page = (title: string) =>
  `<!doctype html><html><head><title>${title}</title></head><body>1</body></html>`
let alice = ''
let client: Client
let bobToken = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  const bob = await signIn(env, 'bob', { id: INVITED_ID })
  client = await mcpClient(
    env,
    (await connectAgent(env, alice)).tokens.access_token,
  )
  bobToken = (await connectAgent(env, bob)).tokens.access_token
})
afterAll(async () => {
  await client.close()
  await platform.dispose()
})

const get = (url: string, cookie = '') =>
  server.fetch(
    new Request(new URL(url, TEST_ORIGIN), { headers: { Cookie: cookie } }),
    env,
  )
const decksOf = (owner: string) =>
  db.select().from(decks).where(eq(decks.owner_user_id, owner))

/** Presses the manage page's own publish button for one version. */
async function pressPublish(manageUrl: string, uploadId: string) {
  const html = await (await get(manageUrl, alice)).text()
  const forms = html.match(/<form[\s\S]*?<\/form>/g) ?? []
  const form = forms.find(
    (candidate) =>
      /action="[^"]*\/publication"/.test(candidate) &&
      candidate.includes(uploadId) &&
      // A draft's only version is its first row, published by "公開する".
      />\s*公開する\s*</.test(candidate),
  )
  if (!form) throw new Error('No publish button for the version on the page')
  const fields = new URLSearchParams()
  for (const [, name, value] of form.matchAll(
    /<input[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g,
  ))
    fields.set(decodeHTML(name ?? ''), decodeHTML(value ?? ''))
  const action = decodeHTML(/action="([^"]*)"/.exec(form)?.[1] ?? '')
  return server.fetch(
    new Request(new URL(action, TEST_ORIGIN), {
      method: 'POST',
      headers: { Cookie: alice, Origin: TEST_ORIGIN },
      body: fields,
    }),
    env,
  )
}

let made: Record<string, unknown> = {}

test('F23-AC4: Given small HTML, When the agent saves a new slide, Then a slide is made with a URL name from its title, the manage and preview URLs come back, and only the author can see it', async () => {
  const { isError, data } = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    files: [
      { path: 'index.html', text: page('My First Talk') },
      { path: 'assets/app.css', text: 'body { margin: 0 }' },
    ],
  })
  expect(isError).toBe(false)
  made = data
  const uploadId = String(data.uploadId)
  expect(data).toEqual({
    slide: 'my-first-talk',
    uploadId,
    visibility: 'private',
    manageUrl: `${TEST_ORIGIN}/my/slides/my-first-talk`,
    previewUrl: `${TEST_ORIGIN}/@alice/my-first-talk?v=${uploadId}`,
    nextStep: expect.stringContaining('press Publish'),
  })
  const [deck] = await decksOf(OWNER_ID)
  expect(deck).toMatchObject({
    slug: 'my-first-talk',
    public_deployment_id: null,
  })
  const [version] = await db
    .select()
    .from(deployments)
    .where(eq(deployments.id, uploadId))
  expect(version).toMatchObject({
    state: 'ready',
    source: 'mcp',
    title: 'My First Talk',
  })
  // Nobody but the author: no share URL, no manage page, no preview link.
  expect((await get('/@alice/my-first-talk')).status).toBe(404)
  expect((await get(String(data.manageUrl))).status).toBe(401)
  expect((await get(String(data.previewUrl))).status).toBe(404)
  const manage = await get(String(data.manageUrl), alice)
  expect(manage.status).toBe(200)
  expect(await manage.text()).toContain('My First Talk')
  expect((await get(String(data.previewUrl), alice)).status).toBe(200)
  const listed = await callTool(client, 'get', { object: 'slide' })
  expect(listed.data.slides).toEqual([
    expect.objectContaining({
      slide: 'my-first-talk',
      visibility: 'private',
      shareUrl: null,
    }),
  ])
})

test('F23-AC24: Given the slide save made, When its stored index.html is read, Then it is the HTML as passed, without a page script added', async () => {
  const [file] = (
    await db
      .select()
      .from(uploadFiles)
      .where(eq(uploadFiles.deployment_id, String(made.uploadId)))
  ).filter((row) => row.path === 'index.html')
  const stored = await (
    await platform.env.UPLOADS.get(file?.object_key ?? '')
  )?.text()
  expect(stored).toBe(page('My First Talk'))
})

test('F23-AC5: Given the manage page save returned, When the author presses its publish button, Then the slides are readable at the share URL by anyone', async () => {
  const pressed = await pressPublish(
    String(made.manageUrl),
    String(made.uploadId),
  )
  expect(pressed.status).toBe(303)
  expect(pressed.headers.get('location')).toContain('result=applied')
  const shared = await get('/@alice/my-first-talk')
  expect(shared.status).toBe(200)
  expect(await shared.text()).toContain('My First Talk')
  const status = await callTool(client, 'get', {
    object: 'slide',
    slide: 'my-first-talk',
  })
  expect(status.data).toMatchObject({
    visibility: 'public',
    shareUrl: `${TEST_ORIGIN}/@alice/my-first-talk`,
    newestUpload: { isPublicVersion: true },
  })
})

test('Given a title passed beside the files, a title only in Japanese, and the same title again, When the agent saves a new slide, Then the URL name comes from the title given, falls back to `slide`, and is numbered when taken', async () => {
  const named = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    title: 'Keynote 2026',
    files: [{ path: 'index.html', text: page('ignored') }],
  })
  expect(named.data.slide).toBe('keynote-2026')
  const japanese = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    files: [{ path: 'index.html', text: page('発表資料') }],
  })
  expect(japanese.data.slide).toBe('slide')
  const again = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    title: 'Keynote 2026',
    files: [{ path: 'index.html', text: page('second') }],
  })
  expect(again.data.slide).toBe('keynote-2026-2')
})

test.each([
  [
    'HTML larger than a call may carry',
    [{ path: 'index.html', text: 'x'.repeat(MAX_ARGUMENT_BYTES + 1) }],
    'too_large_for_arguments',
  ],
  ['no index.html', [{ path: 'main.html', text: 'x' }], 'invalid_files'],
  [
    'a path that climbs out',
    [
      { path: 'index.html', text: 'x' },
      { path: '../x.css', text: 'x' },
    ],
    'invalid_files',
  ],
])(
  'F23-AC6: Given %s, When the agent saves a new slide, Then it is refused as %s and no slide is made',
  async (_, files, error) => {
    const before = (await decksOf(OWNER_ID)).length
    const { isError, data } = await callTool(client, 'save', {
      object: 'slide',
      create: true,
      files,
    })
    expect(isError).toBe(true)
    expect(data.error).toBe(error)
    expect(await decksOf(OWNER_ID)).toHaveLength(before)
  },
)

test('F42-AC20: Given a newly registered author at the limit of new slides, When their agent calls save for slide, Then it is refused with the reason and when a new slide can be started again, and no slide is made', async () => {
  // The slides the earlier tests made count too: the limit leaves room for
  // exactly one more.
  const decksBefore = await decksOf(OWNER_ID)
  const limited = {
    ...env,
    NEW_AUTHOR_LIMITS: { perDay: decksBefore.length + 1 },
  } as unknown as Env
  const strict = await mcpClient(
    limited,
    (await connectAgent(limited, alice, 'New')).tokens.access_token,
  )
  const [account] = await db
    .select({ at: accounts.created_at })
    .from(accounts)
    .where(eq(accounts.user_id, OWNER_ID))
  const setRegisteredAt = (at: number) =>
    db
      .update(accounts)
      .set({ created_at: at })
      .where(eq(accounts.user_id, OWNER_ID))
  await setRegisteredAt(Math.floor(Date.now() / 1000) - 60)
  try {
    const first = await callTool(strict, 'save', {
      object: 'slide',
      create: true,
      files: [{ path: 'index.html', text: page('Last of the day') }],
    })
    expect(first.isError).toBeFalsy()
    const second = await callTool(strict, 'save', {
      object: 'slide',
      create: true,
      files: [{ path: 'index.html', text: page('One too many today') }],
    })
    expect(second.isError).toBe(true)
    expect(second.data.error).toBe('new_author_limit')
    const placed = (await decksOf(OWNER_ID)).map((row) => row.created_at)
    // Room opens when the perDay-th newest leaves the window: the oldest.
    const availableAt = new Date((Math.min(...placed) + 86_400) * 1000)
      .toISOString()
      .replace('.000Z', 'Z')
    expect(String(second.data.message)).toContain(availableAt)
    expect(String(second.data.help)).toContain('/help/slides/daily-limit')
    expect(await decksOf(OWNER_ID)).toHaveLength(decksBefore.length + 1)
  } finally {
    await setRegisteredAt(account!.at)
    await strict.close()
  }
})

test('F23-AC10: Given an author removed from the registered authors after connecting, When their agent calls save for slide, Then it is refused with the reason and no slide is made', async () => {
  await keepInvited(env.DB, [OWNER_ID])
  const removed = env
  const bobs = await mcpClient(removed, bobToken)
  const { isError, data } = await callTool(bobs, 'save', {
    object: 'slide',
    create: true,
    files: [{ path: 'index.html', text: page('After') }],
  })
  expect(isError).toBe(true)
  expect(data.error).toBe('not_allowed')
  expect(await decksOf(INVITED_ID)).toEqual([])
  await bobs.close()
})

test('F47-AC28: Given save beside the other tools, When they are listed, Then save describes publication and no tool deletes slides', async () => {
  const { tools } = await client.listTools()
  for (const tool of tools)
    expect(tool.name).not.toMatch(/publish|pause|delete|rename|setting/i)
  expect(tools.find((tool) => tool.name === 'save')?.description).toContain(
    'action publish or unpublish',
  )
})

test('F22-AC52, F22-AC54: Given the two hosting settings at the top of the files, When the agent saves a new slide, Then a slide is made and its version holds neither', async () => {
  const { isError, data } = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    files: [
      { path: '_redirects', text: '/* /index.html 200' },
      { path: 'index.html', text: page('Settings Talk') },
      { path: '_headers', text: '/*\n  X-A: b' },
    ],
  })

  expect(isError).toBe(false)
  const rows = await db
    .select({ path: uploadFiles.path })
    .from(uploadFiles)
    .where(eq(uploadFiles.deployment_id, String(data.uploadId)))
  expect(rows.map(({ path }) => path)).toEqual(['index.html'])
})

test('F47-AC2, F47-AC3, F47-AC5, F47-AC8, F47-AC33, F47-AC34: Given upload permission, When an agent saves an external URL, Then it receives a draft management address and a duplicate returns that same address', async () => {
  const save = (url: string) =>
    callTool(client, 'save', { object: 'slide', create: true, url })
  const invalid = await save('https://author@example.net/slides')
  expect(invalid.isError).toBe(true)
  expect(invalid.data.error).toBe('url_credentials')

  const before = await decksOf(OWNER_ID)
  for (const source of [
    'https://talk/6',
    'https://192.0.2.1/a',
    'https://[2001:db8::1]/a',
  ]) {
    const rejected = await save(source)
    expect(rejected.isError).toBe(true)
    expect(rejected.data).toMatchObject({
      error: 'url_not_public',
      message:
        'This is not a public document URL. Enter a URL with a dotted domain name.',
    })
  }
  expect(await decksOf(OWNER_ID)).toEqual(before)
  const first = await save('http://www.example.net/slides/?utm_source=test')
  expect(first.isError).toBeFalsy()
  expect(first.data.state).toBe('draft')
  expect(first.data.warning).toContain('remove X-Frame-Options')
  expect(first.data.warning).toContain('frame-ancestors ' + TEST_ORIGIN)
  expect(first.data.manageUrl).toBe(
    TEST_ORIGIN + '/my/slides/' + first.data.slide,
  )
  const listPage = await get('/my/slides', alice)
  expect(await listPage.text()).toContain('www.example.net/slides/')
  const editPage = await get(String(first.data.manageUrl), alice)
  expect(editPage.status).toBe(200)
  const editHtml = await editPage.text()
  expect(editHtml).toContain('www.example.net/slides/')
  expect(editHtml).toContain('X-Frame-Options')
  expect(editHtml).toContain('frame-ancestors ' + TEST_ORIGIN)
  const upload = await callTool(client, 'save', {
    object: 'slide',
    slide: first.data.slide,
    files: [{ path: 'index.html', text: page('Uploaded version') }],
  })
  expect(upload.isError).toBe(true)
  expect(upload.data).toMatchObject({
    error: 'external_slide',
    message:
      'This slide is hosted externally. Update its files on the original site.',
  })
  const again = await save('https://example.net/slides')
  expect(sourceFetch).toHaveBeenCalledTimes(1)
  expect(again.data).toMatchObject({
    alreadyRegistered: true,
    manageUrl: first.data.manageUrl,
  })
  expect(await decksOf(OWNER_ID)).toHaveLength(before.length + 1)
})

test('F47-AC27: Given an author with twenty slides, When their agent saves a new slide, Then the twenty-first slide belongs to them', async () => {
  for (let index = (await decksOf(OWNER_ID)).length; index < 20; index++) {
    const slug = `existing-${index}`
    await seedDeck(database, slug)
    await seedDeployment(database, slug)
  }
  expect(await decksOf(OWNER_ID)).toHaveLength(20)

  const { isError } = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    files: [{ path: 'index.html', text: page('Twenty first') }],
  })

  expect(isError).toBeFalsy()
  expect(await decksOf(OWNER_ID)).toHaveLength(21)
})

test('F47-AC4: Given another author registered a URL, When an agent submits an equivalent URL, Then it returns the ownership dispute address and creates no deck', async () => {
  await invite(env.DB, emailOf('bob'))
  const url = 'https://speakerdeck.com/example/disputed'
  const first = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    url,
  })
  expect(first.isError).toBe(false)
  const second = await mcpClient(env, bobToken)
  try {
    const before = await decksOf(INVITED_ID)
    const duplicate = await callTool(second, 'save', {
      object: 'slide',
      create: true,
      url: url + '/',
    })
    expect(duplicate.isError).toBe(true)
    expect(duplicate.data.error).toBe('claimed')
    expect(duplicate.data.message).toContain(
      TEST_ORIGIN +
        '/reports/authorship/' +
        String(first.data.slide).slice('external-'.length),
    )
    expect(await decksOf(INVITED_ID)).toEqual(before)
  } finally {
    await second.close()
  }
})

test('F47-AC58, F47-AC54: Given a claimant who issued a code, When their agent saves the URL again, Then each outcome of the check is told truthfully and a match gives them the draft', async () => {
  await invite(env.DB, emailOf('bob'))
  const url = 'https://speakerdeck.com/example/checked-by-agent'
  const first = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    url,
  })
  const deckId = String(first.data.slide).slice('external-'.length)
  const dispute = TEST_ORIGIN + '/reports/authorship/' + deckId
  const bobCookie = await signIn(env, 'bob', { id: INVITED_ID })
  const issued = await server.fetch(
    new Request(dispute + '/code', {
      method: 'POST',
      headers: { Cookie: bobCookie, Origin: TEST_ORIGIN },
    }),
    env,
  )
  expect(issued.status).toBe(303)
  const code = (
    await db
      .select()
      .from(authorshipDisputes)
      .where(eq(authorshipDisputes.deck_id, deckId))
      .get()
  )?.verification_code
  const say = (descriptions: string[]) =>
    pageRead.mockResolvedValue({
      image: null,
      title: 'Talk from the page',
      description: null,
      descriptions,
    })
  const save = async (environment = env) => {
    const agent = await mcpClient(environment, bobToken)
    try {
      return await callTool(agent, 'save', {
        object: 'slide',
        create: true,
        url,
      })
    } finally {
      await agent.close()
    }
  }
  const again = () => db.update(authorshipDisputes).set({ checked_at: null })
  try {
    say(['Nothing here'])
    const missing = await save()
    expect(missing.isError).toBe(true)
    expect(missing.data.error).toBe('verification_code_not_found')
    expect(missing.data.message).toContain('was not found in the description')
    expect(missing.data.message).toContain(dispute + '?result=missing')

    const wait = await save()
    expect(wait.data.error).toBe('verification_check_too_soon')
    expect(wait.data.message).toMatch(
      /from \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ \(UTC\)/u,
    )

    await again()
    say([String(code)])
    const limited = {
      ...env,
      UPLOAD_LIMITS: { startsPerDay: 1 },
    } as unknown as Env
    // A start of the claimant's own fills the limit of one.
    await db.insert(decks).values({
      id: 'bob-start',
      slug: 'bob-start',
      owner_user_id: INVITED_ID,
      created_at: Math.floor(Date.now() / 1000),
    })
    await db.run(
      sql`INSERT INTO external_slides (deck_id, source_url, normalized_url, title) VALUES ('bob-start', 'https://bob.example/a', 'https://bob.example/a', 'a')`,
    )
    const refused = await save(limited)
    expect(refused.data.error).toBe('verification_registration_refused')
    expect(refused.data.message).toContain('the current one stays')
    expect(refused.data.message).toContain('daily limit on upload starts')
    expect(
      (await db.select().from(decks).where(eq(decks.id, deckId)).get())
        ?.deleted_at,
    ).toBeNull()

    await again()
    const switched = await save()
    expect(switched.isError).toBe(false)
    expect(switched.data).toMatchObject({
      state: 'draft',
      ownershipVerified: true,
    })
    expect(String(switched.data.manageUrl)).toContain('/my/slides/external-')
    expect(
      (await db.select().from(decks).where(eq(decks.id, deckId)).get())
        ?.deleted_at,
    ).not.toBeNull()
  } finally {
    pageRead.mockResolvedValue(null)
  }
})

test.each([
  'https://speakerdeck.com/example/queried',
  'https://www.docswell.com/s/example/ZQ1X7P-queried',
])(
  'F47-AC43: Given %s registered by an author, When the same author and another one save it with only a query added, Then the author gets the existing slide and the other the ownership dispute address',
  async (url) => {
    const first = await callTool(client, 'save', {
      object: 'slide',
      create: true,
      url,
    })
    expect(first.isError).toBe(false)
    const mine = await decksOf(OWNER_ID)
    const again = await callTool(client, 'save', {
      object: 'slide',
      create: true,
      url: `${url}?slide=2&ref=x`,
    })
    expect(again.isError).toBeFalsy()
    expect(again.data).toMatchObject({
      alreadyRegistered: true,
      slide: first.data.slide,
      manageUrl: first.data.manageUrl,
    })
    expect(await decksOf(OWNER_ID)).toEqual(mine)

    const second = await mcpClient(env, bobToken)
    try {
      const theirs = await decksOf(INVITED_ID)
      const claimed = await callTool(second, 'save', {
        object: 'slide',
        create: true,
        url: `${url}?slide=2`,
      })
      expect(claimed.isError).toBe(true)
      expect(claimed.data.error).toBe('claimed')
      expect(claimed.data.message).toContain(
        TEST_ORIGIN +
          '/reports/authorship/' +
          String(first.data.slide).slice('external-'.length),
      )
      expect(await decksOf(INVITED_ID)).toEqual(theirs)
    } finally {
      await second.close()
    }
  },
)

test('F47-AC28, F47-AC29, F47-AC30: Given an uploaded draft, When the agent publishes and then unpublishes it, Then anonymous access follows publication', async () => {
  const draft = await callTool(client, 'save', {
    object: 'slide',
    create: true,
    title: 'Publication round trip',
    files: [{ path: 'index.html', text: page('Round trip') }],
  })
  expect(draft.isError).toBe(false)
  const slide = draft.data.slide
  const connection = await connectAgent(
    env,
    alice,
    'Publishing agent',
    'slides:publish',
  )
  const publisher = await mcpClient(env, connection.tokens.access_token)
  const change = (action: string) =>
    callTool(publisher, 'save', { object: 'slide_publication', slide, action })
  const published = await change('publish')
  expect(published.data).toMatchObject({
    state: 'public',
    shareUrl: expect.any(String),
  })
  const url = String(published.data.shareUrl)
  expect((await server.fetch(new Request(url), env)).status).toBe(200)
  expect((await change('unpublish')).data).toMatchObject({
    state: 'draft',
    shareUrl: null,
  })
  expect((await server.fetch(new Request(url), env)).status).toBe(404)
  await publisher.close()
})

test.each(['slides:upload', 'slides:export'])(
  'F47-AC31: Given a connection with only %s, When it asks to publish or unpublish, Then both operations require additional consent',
  async (scope) => {
    const { tokens } = await connectAgent(env, alice, 'Limited agent', scope)
    const limited = await mcpClient(env, tokens.access_token)
    try {
      for (const action of ['publish', 'unpublish']) {
        await expect(
          callTool(limited, 'save', {
            object: 'slide_publication',
            slide: 'publication-round-trip',
            action,
          }),
        ).rejects.toHaveProperty('requiredScope', `slides:publish ${scope}`)
      }
    } finally {
      await limited.close()
    }
  },
)

test('F47-AC29: Given an operator-hidden draft without a ready version, When the owner asks to publish, Then the agent reports the operator hold', async () => {
  await seedDeck(database, 'hidden-draft')
  await db
    .update(decks)
    .set({ hidden_at: 10, hidden_by: 'operator', hidden_reason: 'Held' })
    .where(eq(decks.id, 'hidden-draft'))
  const { tokens } = await connectAgent(
    env,
    alice,
    'Publisher',
    'slides:publish',
  )
  const publisher = await mcpClient(env, tokens.access_token)
  try {
    const result = await callTool(publisher, 'save', {
      object: 'slide_publication',
      slide: 'hidden-draft',
      action: 'publish',
    })
    expect(result.data.error).toBe('hidden')
  } finally {
    await publisher.close()
  }
})
