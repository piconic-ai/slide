import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
beforeAll(() => applyMigrations(platform.env.DB))
afterAll(() => platform.dispose())

const open = (path: string, cookie = '') =>
  server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: cookie ? { Cookie: cookie } : {},
    }),
    env,
  )

/** The text and the marks of the page's own part, without what is hidden. */
async function mainOf(response: Response) {
  const html = withoutBfMarks(await response.text())
  return html.slice(html.indexOf('<main'), html.indexOf('</main>'))
}

test('F22-AC55: Given a visitor and an author, When each opens /upload, Then both get the same page, which may send forms and requests to the service only', async () => {
  const guest = await open('/upload')
  const author = await open('/upload', await signIn(env))
  expect([guest.status, author.status]).toEqual([200, 200])
  const policy = guest.headers.get('Content-Security-Policy')
  for (const part of [
    "default-src 'none'",
    "connect-src 'self'",
    "form-action 'self'",
    "style-src 'self'",
  ])
    expect(policy).toContain(part)
  expect(await mainOf(author)).toBe(await mainOf(guest))
})

test.each([
  {
    lang: 'ja',
    title: 'スライドをアップロード',
    frame: [
      'ここにファイルをドラッグ&amp;ドロップ',
      'または',
      'ファイルを選ぶ',
      'HTML(5 MB まで)か ZIP(展開して 10 MB、1 ファイル 5 MB まで)',
    ],
    url: ['ほかのサイトのスライドは URL で', '登録'],
  },
  {
    lang: 'en',
    title: 'Upload your slides',
    frame: [
      'Drag &amp; drop your file here',
      'or',
      'Choose a file',
      'HTML (up to 5 MB) or ZIP (up to 10 MB unzipped, 5 MB a file)',
    ],
    url: ['Slides on another site, by URL', 'Add'],
  },
])(
  'F22-AC56: Given the page in $lang, When it opens, Then the title, the frame with its mark, words, button and limits, and the field for a URL follow one another',
  async ({ lang, title, frame, url }) => {
    const main = await mainOf(await open('/upload?lang=' + lang))
    expect(main.match(/<h1[^>]*>[^<]*/g)).toEqual([`<h1>${title}`])
    const parts = [
      `<h1>${title}</h1>`,
      'class="drop-frame"',
      'class="drop-mark"',
      ...frame.map((words) => `>${words}<`),
      'data-source-form',
      ...url.map((words) => `>${words}<`),
    ]
    let at = -1
    for (const part of parts) {
      const next = main.indexOf(part, at + 1)
      expect(next, part).toBeGreaterThan(at)
      at = next
    }
  },
)

test('F28-AC56: Given someone who has not chosen a handle yet, When they open /upload, Then they choose it first and come back', async () => {
  const cookie = await signIn(env, 'newbie', { welcomed: false })
  const response = await open('/upload', cookie)
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe('/welcome?to=upload')

  const chosen = await server.fetch(
    new Request(TEST_ORIGIN + '/welcome', {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({
        handle: 'newbie',
        name: 'Newbie',
        to: 'upload',
        terms: 'on',
      }),
    }),
    env,
  )
  expect(chosen.headers.get('Location')).toBe('/upload')
  expect((await open('/upload', cookie)).status).toBe(200)
})
