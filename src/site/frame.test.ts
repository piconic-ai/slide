import { withoutBfMarks } from './test-bf-marks'
import { DomUtils, parseDocument } from 'htmlparser2'
import { href as names } from '../../dist/name-faces-css.json'
import { href as stylesheet } from '../../dist/service-css.json'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

// The top page is public/index.html from `pnpm build`; CI builds before testing.
const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
let cookie = ''
beforeAll(async () => {
  await applyMigrations(platform.env.DB)
  // Signing in records the handle "owner".
  cookie = await signIn(env)
  await seedPublic(platform.env.DB, 'talk', 1, 'Talk')
})
afterAll(() => platform.dispose())

const count = (page: string, pattern: RegExp) =>
  (page.match(pattern) ?? []).length

const PAGES: readonly [name: string, path: string, signedIn: boolean][] = [
  ['the top page', '/', false],
  ['a profile', '/@owner', false],
  ['a missing profile', '/@nobody', false],
  ['the viewer of public slides', '/@owner/talk', false],
  ['the viewer, signed in', '/@owner/talk', true],
  ['a missing slide', '/@owner/none', false],
  ['the list of slides', '/my/slides', true],
  ['the list of slides, signed out', '/my/slides', false],
  ['one slide', '/my/slides/talk', true],
  ['a missing slide of the author', '/my/slides/none', true],
  ['the settings', '/settings', true],
  ['the help', '/help', false],
  ['the notifications', '/notifications', true],
  ['the terms', '/terms', false],
  ['the privacy policy', '/privacy', false],
  ['the contact page', '/contact', false],
  ['a page that does not exist', '/no-such-page', false],
  ['the login page', '/login', false],
  ['the upload receipt', '/uploads/x', false],
]

test.each(PAGES)(
  'F03-AC6, F03-AC67, F03-AC222: Given %s, When it is opened, Then the shared document links its initial stylesheet, lets its faces in and orders its header, main and footer',
  async (_name, path, signedIn) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}${path}`, {
        headers: signedIn ? { Cookie: cookie } : {},
      }),
      env,
    )
    const page = await response.text()
    const { children } = parseDocument(page)
    const sheets = DomUtils.findAll(
      (el) =>
        el.name === 'link' &&
        el.attribs.rel?.split(/\s+/).includes('stylesheet'),
      children,
    )
    // The mark, for a tab and for the home screen of a phone (F03-AC221).
    expect(
      DomUtils.findAll(
        (el) => el.name === 'link' && /icon/.test(el.attribs.rel ?? ''),
        children,
      ).map((el) => el.attribs.href),
    ).toEqual(['/favicon.ico', '/favicon.svg', '/apple-touch-icon.png'])
    expect(response.headers.get('X-Service-Stylesheet')).toBe(stylesheet)
    expect(sheets.map((el) => el.attribs.href)).toEqual([
      names,
      names,
      stylesheet,
    ])
    // No page waits for the faces of names: they are linked for print, and
    // share.js hands them to the screen. Without scripts the page waits.
    expect(sheets[0]!.attribs).toMatchObject({
      media: 'print',
      'data-name-faces': '',
    })
    expect(sheets[1]!.parent).toMatchObject({ name: 'noscript' })
    // The faces of the sheet come from this origin and no other (F03-AC222).
    // The upload receipt is answered without a policy.
    if (path !== '/uploads/x')
      expect(
        response.headers
          .get('Content-Security-Policy')
          ?.match(/font-src [^;]*/g),
      ).toEqual(["font-src 'self'"])
    // The static home page omits the optional opening and closing head tags.
    const beforeBody = page.split(/<body[\s>]/i)[0]
    expect(beforeBody).toContain(`href="${stylesheet}"`)
    expect(
      DomUtils.findAll((el) => el.name === 'style', children),
    ).toHaveLength(0)
    expect(count(page, /<header class="site-header"/g)).toBe(1)
    expect(count(page, /<main[\s>]/g)).toBe(1)
    expect(count(page, /<\/main>/g)).toBe(1)
    expect(count(page, /<footer class="site-footer"/g)).toBe(1)
    const header = page.indexOf('<header class="site-header"')
    const main = page.search(/<main[\s>]/)
    const end = page.indexOf('</main>')
    const footer = page.indexOf('<footer class="site-footer"')
    expect(header).toBeLessThan(main)
    expect(main).toBeLessThan(end)
    expect(end).toBeLessThan(footer)
    expect(page).toMatch(/<script src="\/share\.js" defer(="")?><\/script>/)
  },
)

test('F03-AC277: Given a page as written, When no script has run, Then it does not say who reads it, the way in is offered without scripts, and what draws the account that a browser knows comes ahead of the stylesheet', async () => {
  const page = withoutBfMarks(
    await (await server.fetch(new Request(`${TEST_ORIGIN}/help`), env)).text(),
  )
  const root = parseDocument(page)
  const account = DomUtils.findOne(
    (element) => Object.hasOwn(element.attribs, 'data-account-menu'),
    root.children,
  )
  expect(account).toBeTruthy()
  expect(account!.attribs).not.toHaveProperty('data-who')
  expect(page).toContain('<noscript><a href="/login">ログイン</a></noscript>')
  const early = page.search(
    /<script src="[^"]*\/known-account-[^"]*"><\/script>/,
  )
  expect(early).toBeGreaterThan(0)
  expect(early).toBeLessThan(page.indexOf('rel="stylesheet"'))
})

test('F03-AC6, F03-AC279, F03-AC280: Given the shared header and footer, When a page is opened in Japanese, Then the footer links the help, the terms and the privacy policy, and the header alone offers the other language', async () => {
  const page = await (
    await server.fetch(new Request(`${TEST_ORIGIN}/help`), env)
  ).text()
  const footer = withoutBfMarks(
    page.slice(page.indexOf('<footer class="site-footer"')),
  )
  expect(footer).toContain('<a href="/help">ヘルプ</a>')
  expect(footer).toContain('<a href="/terms">規約</a>')
  expect(footer).toContain('<a href="/privacy">プライバシー</a>')
  expect(footer).not.toContain('hreflang')
  expect(page.slice(0, page.indexOf('</header>'))).toContain(
    'href="/help?lang=en"',
  )
})

test.each(PAGES)(
  'F03-AC92: Given %s, When it is opened, Then the shared footer links the GitHub repository, once, outside the main',
  async (_name, path, signedIn) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}${path}`, {
        headers: signedIn ? { Cookie: cookie } : {},
      }),
      env,
    )
    const page = await response.text()
    expect(
      count(page, /href="https:\/\/github\.com\/piconic-ai\/slide"/g),
    ).toBe(1)
    const footer = /<footer class="site-footer"[\s\S]*?<\/footer>/.exec(
      page,
    )?.[0]
    expect(footer).toContain('href="https://github.com/piconic-ai/slide"')
    expect(footer).not.toMatch(/<iframe\b/)
    expect(page.indexOf('</main>')).toBeLessThan(
      page.indexOf('href="https://github.com/piconic-ai/slide"'),
    )
  },
)

// The receipt page of an upload has its own markup and no router.
const MOVING_PAGES = PAGES.filter(([, path]) => !path.startsWith('/uploads/'))

test.each(MOVING_PAGES)(
  'F03-AC233: Given %s, When it is opened, Then only the page and the header’s language links are replaced, with the header and footer around the main',
  async (_name, path, signedIn) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}${path}`, {
        headers: signedIn ? { Cookie: cookie } : {},
      }),
      env,
    )
    const page = await response.text()
    expect(
      [...page.matchAll(/bf-region="([^"]+)"/g)].map((match) => match[1]),
    ).toEqual(['language', 'language-row', 'page'])
    const header = page.slice(
      page.indexOf('<header'),
      page.indexOf('</header>'),
    )
    expect(header).toMatch(/<div class="language"[^>]*bf-region="language"/)
    expect(count(page, /<main bf-region="page">/g)).toBe(1)
    const region = page.slice(
      page.search(/<main bf-region/),
      page.indexOf('</main>'),
    )
    expect(region).toMatch(/<div class="page page-(wide|reading|narrow)/)
    expect(region).not.toContain('site-header')
    expect(region).not.toContain('site-footer')
    // The router runs after the script that draws the header.
    expect(page.indexOf('/share.js')).toBeLessThan(
      page.indexOf('/components/assets/router.js'),
    )
    expect(page).toMatch(
      /<script src="\/components\/assets\/router\.js" type="module"(="")?><\/script>/,
    )
  },
)

test('F03-AC233: Given the receipt page of an upload, When it is opened, Then it is not a region of the router, and a move to it is a page load', async () => {
  const page = await (
    await server.fetch(new Request(`${TEST_ORIGIN}/uploads/x`), env)
  ).text()
  expect(page).not.toContain('bf-region')
})

test.each([
  ['help', '/help', '.help-aims'],
  ['contact', '/contact', '.address'],
  ['the viewer', '/@owner/talk', '.viewer-layout'],
])(
  'F03-AC67: Given %s, When opened, Then the shared head stylesheet supplies the header and page rules across region changes',
  async (_name, path, rule) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}${path}`),
      env,
    )
    const href = response.headers.get('X-Service-Stylesheet')
    expect(href).toMatch(/^\/components\/assets\/app\.[a-f0-9]+\.css$/)
    const page = await response.text()
    const head = page.slice(0, page.indexOf('</head>'))
    expect(head).toContain(`href="${href}"`)
    const region = page.slice(
      page.search(/<main bf-region/),
      page.indexOf('</main>'),
    )
    expect(region).not.toContain('rel="stylesheet"')
    expect(region).not.toContain('<style>')
    const asset = await env.ASSETS.fetch(new URL(href!, TEST_ORIGIN))
    expect(asset.status).toBe(200)
    const css = await asset.text()
    expect(css).toContain('.site-header')
    expect(css).toContain(rule)
  },
)
