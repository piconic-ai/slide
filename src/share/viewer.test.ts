import { deckColours } from '../decks/chosen-colours'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { pageContext } from '../site/test-page-context'
import { viewerPage } from './pages'
import { getPlatformProxy } from '../test-platform'
import { resolvedWorker } from '../test-worker-config'
import { rateLimitOf } from '../worker-config'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { viewerAuthorIn, viewerFollowIn } from './test-viewer-author'
import { isIndexablePath } from '../site/indexing'
import { limitGroupOf } from '../site/rate-limit-policy'
import {
  INVITED_ID,
  resetTables,
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
  withInvited,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let owner = ''
let revision = 0
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
  // Signing in records the handle "owner".
  owner = await signIn(env)
  revision = 0
})
afterAll(() => platform.dispose())

const view = (path: string, environment = env) =>
  server.fetch(new Request(`${TEST_ORIGIN}${path}`), environment)

async function act(body: Record<string, unknown>) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/api/slides/talk/publication`, {
      method: 'POST',
      headers: {
        Cookie: owner,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...body, expectedRevision: revision }),
    }),
    env,
  )
  expect(response.status).toBe(200)
  revision++
}

const frameSource = (page: string) =>
  /<iframe\s[^>]*src="([^"]+)"/.exec(page)?.[1] ?? null

async function expectUnavailable(
  response: Response,
  heading = 'この資料は公開されていません',
) {
  expect(response.status).toBe(404)
  expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
  expect(response.headers.get('Cache-Control')).toBe('no-cache, no-transform')
  const policy = response.headers.get('Content-Security-Policy')
  expect(policy).toContain("style-src 'self'")
  expect(policy).toContain("frame-ancestors 'none'")
  const stylesheet = response.headers.get('X-Service-Stylesheet')
  expect(stylesheet).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/)
  const body = await response.text()
  expect(body).toContain(`<h1>${heading}</h1>`)
  expect(body).toContain(`href="${stylesheet}"`)
  expect(body).not.toMatch(/<style\b|<iframe\b|property="og:/)
  return body
}

test('F03-AC6: Given a missing profile or one of its lists, When opened in English, Then the reader sees the profile-specific 404', async () => {
  for (const path of [
    '',
    '/following',
    '/followers',
    '/citing',
    '/cited',
    '/communities',
  ]) {
    const response = await view(`/@missing${path}?lang=en`)
    await expectUnavailable(response, 'This page was not found')
  }
})

test('F53-AC1, F53-AC4, F53-AC17: Given a public deck, When its page is reached from a page of the service and from elsewhere, Then only the first waits for what shows the cover, ahead of the stylesheet, and is drawn no earlier than its title is read', async () => {
  await act({
    action: 'publish',
    deploymentId: await seedDeployment(db, 'talk'),
  })
  const read = async (from: string) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}/@owner/talk`, {
        headers: { 'Sec-Fetch-Site': from },
      }),
      env,
    )
    expect(response.headers.get('Vary')).toContain('Sec-Fetch-Site')
    const page = await response.text()
    const scripts = page.match(/<script [^>]*opened-slide-[^>]*>/g)!
    expect(scripts).toHaveLength(1)
    // Of the title alone, which the page has but once.
    expect(page.match(/id="slide-title"><h1>/g)).toHaveLength(1)
    return {
      whole: /<link rel="expect" href="#slide-title" blocking="render"/.test(
        page.split('<body')[0]!,
      ),
      waits: !/ (defer|async|type="module")/.test(scripts[0]!),
      first: page.indexOf(scripts[0]!) < page.indexOf('rel="stylesheet"'),
    }
  }
  expect(await read('same-origin')).toEqual({
    whole: true,
    waits: true,
    first: true,
  })
  for (const from of ['none', 'cross-site'])
    expect(await read(from)).toEqual({
      whole: false,
      waits: false,
      first: false,
    })
})

test('Given a public deck, When its share URL is opened, Then the viewer frames that deployment in a sandbox', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const response = await view('/@owner/talk')
  expect(response.status).toBe(200)
  const page = await response.text()
  const origin = `https://d-${id}.content.example`
  expect(page).toContain(
    `<link rel="canonical" href="${TEST_ORIGIN}/@owner/talk"`,
  )
  expect(page).toContain('data-service-stylesheet')
  expect(frameSource(page)).toBe(`${origin}/`)
  expect(page).toContain('sandbox="allow-scripts allow-same-origin"')
  expect(page).toContain(`value="${TEST_ORIGIN}/@owner/talk"`)
  expect(response.headers.get('Cache-Control')).toBe('no-cache, no-transform')
  expect(response.headers.get('X-Robots-Tag')).toBeNull()
  expect(response.headers.get('X-Frame-Options')).toBe('DENY')
  expect(response.headers.get('Content-Security-Policy')).toBe(
    `default-src 'none'; frame-src ${origin} 'self'; script-src 'self'; connect-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https://*.content.example; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  )
})

test('PRV-AC5: Given a Worker that shares the domain of the slides with another, When a share URL is opened, Then the slides come from the host that is its own, and the policy lets them', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const shared = {
    ...env,
    CONTENT_ORIGIN: 'https://*-preview.content.example',
  } as unknown as Env
  const response = await view('/@owner/talk', shared)
  const origin = `https://d-${id}-preview.content.example`
  expect(frameSource(await response.text())).toBe(`${origin}/`)
  const policy = response.headers.get('Content-Security-Policy')
  expect(policy).toContain(`frame-src ${origin} 'self';`)
  expect(policy).toContain("img-src 'self' https://*.content.example;")
  const theirs = await server.fetch(
    new Request(`https://d-${id}.content.example/`),
    shared,
  )
  expect(theirs.status).toBe(404)
})

test('Given a public deck is replaced, When the share URL is opened, Then it frames the new deployment', async () => {
  const first = await seedDeployment(db, 'talk')
  const second = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: first })
  await act({ action: 'publish', deploymentId: second })
  const page = await (await view('/@owner/talk')).text()
  expect(frameSource(page)).toBe(`https://d-${second}.content.example/`)
})

test('F17-AC16: Given a public deck, When its viewer is opened, Then reporting that deck is one item of the “more” menu, and not in the share menu', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const page = await (await view('/@owner/talk')).text()
  const menu =
    /<details class="action-menu more-menu" data-menu(?:="")?(?: bf-s="[^"]*")?>([\s\S]*?)<\/details>/.exec(
      page,
    )?.[1]
  expect(menu).toMatch(
    /<summary class="button-icon" aria-label="そのほかの操作"(?: bf="s\d+")?>\s*<span aria-hidden="true">⋯<\/span>\s*<\/summary>/,
  )
  expect(menu).toContain('href="/reports/new?slide=%2F%40owner%2Ftalk"')
  expect(menu).toContain('通報する')
  // The share menu holds no way to report.
  const share =
    /<details class="action-menu share-menu" data-menu[^>]*>([\s\S]*?)<\/details>/.exec(
      page,
    )?.[1]
  expect(share).toContain('URL をコピー')
  expect(share).not.toContain('/reports/new')
})

test('F17-AC16: Given a share URL with a page number, When its viewer is opened, Then the report link carries that page', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const page = await (await view('/@owner/talk/3')).text()
  expect(page).toContain('href="/reports/new?slide=%2F%40owner%2Ftalk%2F3"')
})

test('F03-AC13: Given a share URL with a page number, When its viewer is opened, Then the link the menu copies is the share URL without the page', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const page = await (await view('/@owner/talk/3')).text()
  expect(frameSource(page)).toBe(`https://d-${id}.content.example/#3`)
  const field = /<input\b[^>]*id="share-url"[^>]*>/.exec(page)?.[0]
  expect(field).toContain(`value="${TEST_ORIGIN}/@owner/talk"`)
  // The page's own URL is known only once the slides tell their page.
  expect(page).not.toContain(`value="${TEST_ORIGIN}/@owner/talk/3"`)
})

test('Given a draft deck with a ready deployment, When its share URL is opened, Then it is unavailable', async () => {
  await seedDeployment(db, 'talk')
  await expectUnavailable(await view('/@owner/talk'))
})

test('Given a paused deck, When its share URL is opened, Then it is unavailable', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  await act({ action: 'pause' })
  const body = await expectUnavailable(
    await view('/@owner/talk?lang=en'),
    'These slides are not available',
  )
  expect(body).not.toContain(id)
})

test.each(['/@owner/missing', '/@someone/talk', '/@owner/-x', '/@a_b/talk'])(
  'Given %s, When opened, Then it looks the same as an unpublished deck',
  async (path) => {
    const id = await seedDeployment(db, 'talk')
    await act({ action: 'publish', deploymentId: id })
    await expectUnavailable(await view(path))
  },
)

test('Given content delivery is not configured, When a public share URL is opened, Then it is unavailable', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  await expectUnavailable(
    await view('/@owner/talk', {
      ...env,
      CONTENT_ORIGIN: '',
    } as unknown as Env),
  )
})

test.each([
  '/@Owner/Talk',
  '/@owner/talk/',
  '/%40owner/talk',
  '/@owner/t%61lk',
])(
  'Given the spelling %s, When opened, Then it redirects to the canonical share URL',
  async (path) => {
    const response = await view(path)
    expect(response.status).toBe(301)
    expect(response.headers.get('Location')).toBe('/@owner/talk')
    expect(response.headers.get('Cache-Control')).toBe('no-cache')
  },
)

test.each(['/@owner/talk/extra', '/%40', '/@owner%2Ftalk/x'])(
  'Given %s under share URLs, When opened, Then it is the unavailable page, not indexed',
  async (path) => {
    const id = await seedDeployment(db, 'talk')
    await act({ action: 'publish', deploymentId: id })
    await expectUnavailable(await view(path))
  },
)

test('Given a public deck, When its share URL is requested with HEAD, Then it answers like GET without a body', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/@owner/talk`, { method: 'HEAD' }),
    env,
  )
  expect(response.status).toBe(200)
  expect(await response.text()).toBe('')
})

test('Given share URLs, When grouped for rate limits, Then they count against the viewer budget', async () => {
  expect(limitGroupOf('/@owner/talk')).toBe('viewer')
  expect(limitGroupOf('/%40owner/talk')).toBe('viewer')
  expect(
    rateLimitOf(await resolvedWorker('production'), 'VIEWER_RATE_LIMITER'),
  ).toEqual({ limit: 5_000_000, period: 60 })
})

test('Given an error page under share URLs, When answered, Then only a 200 viewer may be indexed', async () => {
  expect(isIndexablePath('/@owner/talk')).toBe(true)
  const response = await view('/@owner/talk')
  expect(response.status).toBe(404)
  expect(response.headers.get('X-Robots-Tag')).toBe('noindex')
  const missing = await view('/missing')
  expect(missing.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
})

test('F22-AC62: Given the deck page, When the deck is a draft or public, Then it shows no share URL and no copy action either way: the draft has the way to change the end of the URL, the public one has no URL frame', async () => {
  const deckPage = async () =>
    (
      await server.fetch(
        new Request(`${TEST_ORIGIN}/my/slides/talk`, {
          headers: { Cookie: owner },
        }),
        env,
      )
    ).text()
  const id = await seedDeployment(db, 'talk')
  const draft = await deckPage()
  expect(draft).not.toContain(`value="${TEST_ORIGIN}/@owner/talk"`)
  expect(draft).not.toContain('data-viewer-copy="share-url"')
  expect(draft).toContain('data-deck-frame="url"')
  expect(draft).toMatch(/<details\s+class="edit-item"[^>]*id="url"/)
  await act({ action: 'publish', deploymentId: id })
  const page = await deckPage()
  expect(page).not.toContain('data-deck-frame="url"')
  expect(page).not.toContain('data-viewer-copy="share-url"')
  expect(page).not.toContain(`value="${TEST_ORIGIN}/@owner/talk"`)
})

test('F03-AC7: Given a public deck and a link it makes to itself, When its viewer is opened, Then no timeline of posts, no event and no running frame of another deck shows, and only the deck is framed', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  await db.batch([
    db.prepare(
      `INSERT INTO citations (deployment_id, target_handle, target_slug, target_page) VALUES ('${id}', 'owner', 'talk', 2)`,
    ),
  ])

  const response = await view('/@owner/talk')
  expect(response.status).toBe(200)
  const page = await response.text()

  for (const gone of [
    'data-embed',
    'platform.twitter.com',
    'class="timeline"',
    'id="reactions"',
    'ToKyoto.js',
    'Kyoto.js',
    'kyotojs',
    'class="events"',
    'data-mini',
  ])
    expect(page).not.toContain(gone)
  expect(page.match(/<iframe\b/g)).toHaveLength(1)
  expect(response.headers.get('Content-Security-Policy')).toContain(
    `frame-src https://d-${id}.content.example 'self';`,
  )
})

test.each([
  'deck preview',
  'article preview',
  'owner launch',
  'disabled list translation',
])(
  'F50-AC268 F50-AC294: Given %s, When rendering the viewer, Then the lists have neither a translation island nor a hold request',
  async (scenario) => {
    const path = '/@owner/talk'
    const page = await viewerPage(
      pageContext('ja', path),
      {
        handle: 'owner',
        slug: 'talk',
        title: 'Talk',
        colours: 'mikan',
        description: null,
        imageUrl: TEST_ORIGIN + '/cover',
        shareUrl: TEST_ORIGIN + path,
        contentUrl: 'https://content.example/',
        firstPicture: null,
        launch:
          scenario === 'owner launch'
            ? { action: 'https://content.example/launch', token: 'token' }
            : null,
        preview:
          scenario === 'deck preview'
            ? {
                kind: 'draft',
                publish: {
                  source: 'hosted',
                  action: '/my/slides/talk/publish',
                  deploymentId: 'version',
                  revision: 1,
                },
              }
            : null,
        articlePreview:
          scenario === 'article preview'
            ? { action: '/my/slides/talk', body: 'Draft', revision: 1 }
            : null,
        coverFace: null,
        translation: null,
        offline: null,
        controls: 'signed-out',
        editPath: null,
        author: { name: null, avatarUrl: null },
        listsVersion: 'version',
        listCaps:
          scenario === 'disabled list translation'
            ? undefined
            : { maxSentences: 10, maxSentenceChars: 100, maxTotalChars: 1000 },
        links: [],
        events: [],
        article: null,
        reader: null,
        notes: [],
      },
      'ja',
    )
    const html = String(page)
    expect(html).not.toContain('bf-s="ListTitleTranslation_')
    const anchor = DomUtils.findOne(
      (node) => node.attribs['data-viewer-lists-url'] !== undefined,
      parseDocument(html).children,
    )
    expect(anchor).toBeTruthy()
    const url = new URL(anchor!.attribs['data-viewer-lists-url'], TEST_ORIGIN)
    expect(url.searchParams.has('translate')).toBe(false)
  },
)

test('Given the same published version, when the reader opens its viewer twice, then the deferred lists have identical initial markup', async () => {
  const deployment = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: deployment })
  async function listsAnchor() {
    const response = await view('/@owner/talk')
    expect(response.status).toBe(200)
    const element = DomUtils.findOne(
      (node) => node.attribs['data-viewer-lists-url'] !== undefined,
      parseDocument(await response.text()).children,
    )
    expect(element).toBeTruthy()
    return DomUtils.getOuterHTML(element!)
  }
  expect(await listsAnchor()).toBe(await listsAnchor())
})

test('F03-AC271, F03-AC272, F03-AC273, F03-AC231: Given a public deck, When its viewer is opened, Then its author with the marks, the slides, the row of pages, the note, the title, the description and the places for citations come in that order, in the colours of the slides, which are not chosen here', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  await db
    .prepare('UPDATE deployments SET title = ?, description = ? WHERE id = ?')
    .bind('Good talk', 'What it is about', id)
    .run()

  const page = await (await view('/@owner/talk')).text()

  const order = [
    'class="viewer-author"',
    'class="viewer-actions"',
    '<iframe',
    'class="viewer-nav"',
    'class="viewer-note"',
    '<h1>Good talk</h1>',
    'class="viewer-description"',
    'data-reader-lists="cites"',
    'data-reader-lists="cited-by"',
  ].map((part) => page.indexOf(part))
  expect(order.every((at) => at > -1)).toBe(true)
  expect(order).toEqual([...order].sort((a, b) => a - b))
  // Full screen ends the row of pages.
  expect(
    page
      .slice(order[3], order[4])
      .match(/<button\b[^>]*data-viewer-fullscreen="deck"/g),
  ).toHaveLength(1)
  expect(page.slice(order[4], order[5])).toContain('data-login-prompt="sticky"')
  // With the author stand the "+", share, and the rest.
  const actions = viewerAuthorIn(page)
  expect(viewerFollowIn(page)?.label).toBe('@owner をフォローする')
  expect(actions).not.toContain('sticky')
  expect(actions.match(/<summary\b/g)).toHaveLength(2)
  expect(actions).toMatch(
    /<summary class="button-primary share-trigger"[^>]*>[\s\S]*?>共有(?:<!--[^>]*-->)?<\/span\s*>\s*<\/summary>/,
  )
  expect(actions).toContain('aria-label="そのほかの操作"')
  expect(actions).toContain('href="/reports/new?slide=%2F%40owner%2Ftalk"')
  expect(page).toContain(
    `data-colours="${deckColours({ id: 'talk', colours: null })}"`,
  )
  expect(page).not.toContain('スライドの色')
  // The header is the one every page shares.
  expect(page).toContain('<header class="site-header"')
  expect(page).not.toContain('class="langs"')
})

test('F03-AC290: Given public slides, When they are opened, Then the page has the picture of their first page if that is the one, and none for another page, or for slides with a cover of their own', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const picture = async (path: string, site = 'none') => {
    const request = new Request(TEST_ORIGIN + path, {
      headers: { 'Sec-Fetch-Site': site },
    })
    const page = await (await server.fetch(request, env)).text()
    const tag = /<img\b[^>]*class="first-picture"[^>]*>/.exec(page)?.[0]
    return (
      tag &&
      Object.fromEntries(
        [...tag.matchAll(/ ([a-z]+)="([^"]*)"/g)].map(([, key, value]) => [
          key,
          value,
        ]),
      )
    )
  }
  const seen = {
    class: 'first-picture',
    src: `/covers/small/960/${id}.webp`,
    alt: '',
  }
  expect(await picture('/@owner/talk')).toEqual({
    ...seen,
    loading: 'eager',
    fetchpriority: 'high',
  })
  // Who comes from a page of ours may bring the cover of a list instead.
  expect(await picture('/@owner/talk', 'same-origin')).toEqual({
    ...seen,
    loading: 'lazy',
  })
  expect(await picture('/@owner/talk/2')).toBeUndefined()
  await db
    .prepare("UPDATE deployments SET cover_path = 'og.png' WHERE id = ?")
    .bind(id)
    .run()
  expect(await picture('/@owner/talk')).toBeUndefined()
})

test('F03-AC271: Given a reader signed in as someone else, When the viewer is opened, Then the “more” menu leads to reporting and to muting the author', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const invited = withInvited(env)
  const reader = await signIn(invited, 'reader', { id: INVITED_ID })

  const page = await (
    await server.fetch(
      new Request(`${TEST_ORIGIN}/@owner/talk`, {
        headers: { Cookie: reader },
      }),
      invited,
    )
  ).text()

  const menu =
    /<details class="action-menu more-menu" data-menu(?:="")?(?: bf-s="[^"]*")?>([\s\S]*?)<\/details>/.exec(
      page,
    )?.[1] ?? ''
  expect(menu).toContain('href="/reports/new?slide=%2F%40owner%2Ftalk"')
  expect(menu).toContain(
    'href="/mutes/new?handle=owner&amp;slide=%2F%40owner%2Ftalk"',
  )
  const mute = DomUtils.findOne(
    (element) =>
      element.name === 'a' &&
      element.attribs['data-viewer-relation'] === 'mute',
    parseDocument(menu).children,
  )
  expect(mute && DomUtils.textContent(mute).trim()).toBe('この作者をミュート')
})

const viewerAs = async (
  cookie: string | null,
  environment = env,
  path = '/@owner/talk',
) => {
  const response = await server.fetch(
    new Request(
      `${TEST_ORIGIN}${path}`,
      cookie ? { headers: { Cookie: cookie } } : {},
    ),
    environment,
  )
  expect(response.status).toBe(200)
  return response.text()
}

test('F03-AC282, F03-AC30: Given the author opens the viewer of their own public slides, When it is drawn, Then “edit” opens the slides’ editing page from the menu alone, and a reader’s “+” is not there', async () => {
  await act({
    action: 'publish',
    deploymentId: await seedDeployment(db, 'talk'),
  })
  const page = await viewerAs(owner)
  const author = viewerAuthorIn(page)
  expect(author.split('more-menu')[1]).toMatch(
    /<div class="menu-items"[^>]*>(?:<!--[^>]*-->)*<a class="viewer-edit" href="\/my\/slides\/talk"\s*>編集する<\/a/,
  )
  expect(author).not.toContain('フォロー')
  expect(page.match(/編集する/gu)).toHaveLength(1)
})

test('F03-AC31: Given another author signed in, When they open the viewer, Then there is no “edit”', async () => {
  await act({
    action: 'publish',
    deploymentId: await seedDeployment(db, 'talk'),
  })
  const invited = withInvited(env)
  const other = await signIn(invited, 'other-author', { id: INVITED_ID })
  expect(await viewerAs(other, invited)).not.toContain('編集する')
})

test('F03-AC32: Given nobody signed in, When the viewer is opened, Then there is no “edit”', async () => {
  await act({
    action: 'publish',
    deploymentId: await seedDeployment(db, 'talk'),
  })
  expect(await viewerAs(null)).not.toContain('編集する')
})
