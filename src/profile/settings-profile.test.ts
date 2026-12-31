import { SETTINGS_PATHS } from '../site/settings-list'
import { DomUtils, parseDocument } from 'htmlparser2'
import { withoutBfMarks } from '../site/test-bf-marks'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { profileLinks, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = testEnv(platform.env) as unknown as Env
let cookie = ''

beforeAll(async () => {
  await applyMigrations(database)
  cookie = await signIn(env, 'owner', { name: 'Old name' })
  expect(cookie).not.toBe('')
})
beforeEach(async () => {
  await db.delete(profileLinks)
  await db.update(profiles).set({
    name: 'Old name',
    bio: null,
    location: null,
    website: null,
  })
})
afterAll(() => platform.dispose())

const get = (path: string, signedIn = true) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), {
      headers: signedIn ? { Cookie: cookie } : {},
    }),
    env,
  )

/** The page's own content: the style, header and footer say more. */
const mainOf = (page: string) =>
  page.slice(page.indexOf('<main'), page.indexOf('</main>'))

const save = (
  fields: [string, string][],
  headers: Record<string, string> = {},
) =>
  server.fetch(
    new Request(new URL('/settings/profile', TEST_ORIGIN), {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN, ...headers },
      body: new URLSearchParams(fields),
    }),
    env,
  )

const full: [string, string][] = [
  ['name', 'Kenta Demo'],
  ['bio', 'I write slides.'],
  ['location', 'Tokyo'],
  ['website', 'https://example.com/me'],
  ['link', 'https://bsky.app/profile/kenta'],
  ['link', ''],
  ['link', 'https://github.com/kenta'],
]

const headingOf = (page: string) =>
  DomUtils.textContent(
    DomUtils.getElementsByTagName('h1', parseDocument(page).children),
  ).trim()

test('F28-AC35: Given a profile written in settings, When it is saved and the profile is opened, Then every field shows there', async () => {
  const saved = await save(full)
  expect(saved.status).toBe(303)
  expect(saved.headers.get('location')).toBe('/settings/profile?saved=profile')
  const page = await (await get('/@owner')).text()
  expect(headingOf(page)).toBe('Kenta Demo')
  expect(page).toContain('I write slides.')
  expect(page).toContain('Tokyo')
  expect(page).toContain('href="https://example.com/me"')
  expect(page).toContain('href="https://bsky.app/profile/kenta"')
  expect(page).toContain('href="https://github.com/kenta"')
})

test('F21-AC57: Given a saved display name, When the profile is opened, Then the name is its heading', async () => {
  await save([['name', 'Renamed']])
  expect(headingOf(await (await get('/@owner')).text())).toBe('Renamed')
})

test('F21-AC58: Given a saved location, website and social links, When the profile is opened, Then each shows, in the order written, with links that leave the service marked', async () => {
  await save(full)
  const page = mainOf(await (await get('/@owner')).text())
  expect(page).toContain('Tokyo')
  const sns = [
    ...page.matchAll(/href="(https:\/\/(?:bsky\.app|github\.com)[^"]*)"/g),
  ]
  expect(sns.map(([, href]) => href)).toEqual([
    'https://bsky.app/profile/kenta',
    'https://github.com/kenta',
  ])
  expect(page).toMatch(
    /href="https:\/\/example\.com\/me"[^>]*rel="[^"]*nofollow[^"]*"/,
  )
})

test('F21-AC59: Given a saved bio with line breaks, When the profile is opened, Then the bio shows, breaks kept (provisional)', async () => {
  await save([
    ['name', 'N'],
    ['bio', 'line one\r\nline two'],
  ])
  expect(await (await get('/@owner')).text()).toContain(
    '<p class="profile-bio">line one\nline two</p>',
  )
})

test('F21-AC60: Given the location, website, links and bio were emptied, When the profile is opened, Then no such row, heading or empty paragraph is left', async () => {
  await save(full)
  await save([
    ['name', 'Kenta Demo'],
    ['link', ''],
    ['link', ''],
    ['link', ''],
  ])
  const page = mainOf(await (await get('/@owner')).text())
  expect(page).not.toContain('profile-bio')
  expect(page).not.toContain('Tokyo')
  expect(page).not.toContain('場所')
})

test('F28-AC35: Given a profile that was saved, When settings are opened, Then the form holds the saved values', async () => {
  await save(full)
  const page = await (await get('/settings/profile?saved=profile')).text()
  expect(page).toContain('value="Kenta Demo"')
  expect(page).toContain('I write slides.</textarea>')
  expect(page).toContain('value="https://example.com/me"')
  expect(page).toContain('value="https://bsky.app/profile/kenta"')
  expect(page).toContain('value="https://github.com/kenta"')
  expect(page).toContain('role="status"')
})

test('F28-AC36: Given an empty display name, When the form is saved, Then it is refused with the reason, what was typed is kept, and nothing is stored', async () => {
  const refused = await save([
    ['name', '   '],
    ['bio', 'typed bio'],
  ])
  expect(refused.status).toBe(400)
  const page = await refused.text()
  expect(page).toContain('表示名を入力してください')
  expect(page).toContain('typed bio</textarea>')
  // Only the field to fix is marked, and it is tied to the reason.
  expect(page).toContain(
    'id="profile-name" aria-invalid="true" aria-describedby="profile-name-error"',
  )
  expect(withoutBfMarks(page)).toContain(
    '<p class="field-error" id="profile-name-error" role="alert">表示名を入力してください',
  )
  expect(page.match(/aria-invalid="true"/g)).toHaveLength(1)
  expect(page).not.toContain('profile-bio-error')
  const row = await db.select().from(profiles).get()
  expect(row?.name).toBe('Old name')
  expect(row?.bio).toBeNull()
})

test('F28-AC37: Given values over their limits, When the form is saved, Then each refusal names its limit and nothing is stored', async () => {
  const refused = await save([
    ['name', 'a'.repeat(51)],
    ['bio', 'a'.repeat(161)],
    ['location', 'a'.repeat(51)],
  ])
  expect(refused.status).toBe(400)
  const page = await refused.text()
  expect(page).toContain('50 文字までです。')
  expect(page).toContain('160 文字までです。')
  expect((await db.select().from(profiles).get())?.name).toBe('Old name')
  const exact = await save([
    ['name', 'a'.repeat(50)],
    ['bio', 'a'.repeat(160)],
    ['location', 'a'.repeat(50)],
  ])
  expect(exact.status).toBe(303)
})

test('F28-AC38: Given an http, javascript or schemeless address, When the form is saved, Then it is refused with the reason and nothing is stored', async () => {
  for (const address of [
    'http://example.com',
    'javascript:alert(1)',
    'example.com',
  ]) {
    const refused = await save([
      ['name', 'N'],
      ['website', address],
    ])
    expect(refused.status).toBe(400)
    expect(await refused.text()).toMatch(/https:\/\//)
  }
  expect(await db.select().from(profileLinks)).toEqual([])
  const link = await save([
    ['name', 'N'],
    ['link', 'http://x.com/a'],
  ])
  expect(link.status).toBe(400)
})

test('F28-AC39: Given four social links, When the form is saved, Then it is refused, and three are accepted', async () => {
  const four: [string, string][] = [
    ['name', 'N'],
    ...[1, 2, 3, 4].map((n): [string, string] => [
      'link',
      `https://e.com/${n}`,
    ]),
  ]
  const refused = await save(four)
  expect(refused.status).toBe(400)
  expect(await refused.text()).toContain('SNS のリンクは 3 つまでです。')
  expect(await db.select().from(profileLinks)).toEqual([])
  expect((await save(four.slice(0, 4))).status).toBe(303)
  expect(await db.select().from(profileLinks)).toHaveLength(3)
})

test('F28-AC40: Given a bio written as HTML, When the profile and settings are opened, Then it appears as characters and no element comes from it', async () => {
  const bio = '<img src=x onerror=alert(1)><script>alert(2)</script>'
  await save([
    ['name', 'N'],
    ['bio', bio],
  ])
  for (const path of ['/@owner', '/settings/profile']) {
    const page = await (await get(path)).text()
    expect(page).not.toContain('<img src=x')
    expect(page).not.toContain('<script>alert(2)')
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;')
  }
})

test('F28-AC53: Given settings, When they are opened, Then nothing offers a GitHub sync or says when one last ran', async () => {
  for (const path of ['/settings', ...Object.values(SETTINGS_PATHS)]) {
    const page = await (await get(path)).text()
    expect(page).not.toMatch(
      /GitHub から同期|最後に同期|Sync again|Last synced/i,
    )
    expect(await (await get(path + '?lang=en')).text()).not.toMatch(/sync/i)
  }
})

test('F28-AC54: Given settings, When the account part is read, Then the handle and email show, the handle noted as fixed and the email as visible only to the owner, in both languages', async () => {
  const ja = await (await get('/settings/account')).text()
  expect(ja).toContain('@owner')
  expect(ja).toContain('owner@mail.example')
  expect(ja).toContain('変えられません。')
  expect(ja).toContain('自分にだけ見えます。')
  const en = await (await get('/settings/account?lang=en')).text()
  expect(en).toContain('It cannot be changed.')
  expect(en).toContain('Only you can see it.')
})

test('F28-AC54: Given the owner’s email, When other pages are opened, Then none shows it (D-27)', async () => {
  for (const path of ['/@owner', '/', '/my/slides', '/@owner/following'])
    expect(await (await get(path)).text()).not.toContain('owner@mail.example')
  expect(await (await get('/@owner', false)).text()).not.toContain(
    'mail.example',
  )
})

test('Given no sign-in or a cross-site origin, When the profile is posted, Then nothing is saved', async () => {
  const anonymous = await server.fetch(
    new Request(new URL('/settings/profile', TEST_ORIGIN), {
      method: 'POST',
      headers: { Origin: TEST_ORIGIN },
      body: new URLSearchParams([['name', 'Hacked']]),
    }),
    env,
  )
  expect(anonymous.status).toBe(401)
  const crossSite = await save([['name', 'Hacked']], {
    Origin: 'https://evil.example',
  })
  expect(crossSite.status).toBe(403)
  expect((await db.select().from(profiles).get())?.name).toBe('Old name')
})

test('F28-AC35: Given a stored link that is not https (a row written by hand), When the profile is opened, Then it is not shown as a link', async () => {
  await db.insert(profileLinks).values([
    { user_id: '722500', position: 1, url: 'javascript:alert(1)' },
    { user_id: '722500', position: 2, url: 'https://ok.example/' },
  ])
  const page = await (await get('/@owner')).text()
  expect(page).not.toContain('javascript:')
  expect(page).toContain('href="https://ok.example/"')
})

test('Given settings, When the leaving note is read, Then it says slides, articles and share URLs go, in both languages', async () => {
  expect(await (await get('/settings/account')).text()).toContain(
    '<p>スライド、記事、共有 URL が消えます。</p>',
  )
  expect(await (await get('/settings/account?lang=en')).text()).toContain(
    '<p>Your slides, articles and share URLs will be deleted.</p>',
  )
})

const profileRows = (page: string) => {
  const form = DomUtils.getElementsByTagName(
    'form',
    parseDocument(page).children,
  ).find((element) => element.attribs.class === 'profile-form')!
  return DomUtils.getElementsByTagName('details', form.children).map((row) => {
    const [summary] = DomUtils.getElementsByTagName('summary', row.children)
    const [value] = DomUtils.getElementsByClassName(
      'edit-item-value',
      summary.children,
    )
    return {
      id: row.attribs.id,
      open: 'open' in row.attribs,
      value: DomUtils.textContent(value).trim(),
      text: DomUtils.textContent(row),
    }
  })
}

test('F28-AC129: Given a saved profile, When settings open, Then all six rows are closed and show their values', async () => {
  await save(full)
  const rows = profileRows(await (await get('/settings/profile')).text())
  expect(rows.map((row) => row.id)).toEqual([
    'picture',
    'name',
    'bio',
    'location',
    'website',
    'links',
  ])
  expect(rows.some((row) => row.open)).toBe(false)
  expect(rows.map((row) => row.value)).toEqual([
    'K',
    'Kenta Demo',
    'I write slides.',
    'Tokyo',
    'example.com/me',
    'bsky.app/profile/kenta、github.com/kenta',
  ])
})

test('F28-AC129: Given empty optional fields, When settings open, Then their rows say nothing is written yet', async () => {
  const rows = profileRows(await (await get('/settings/profile')).text())
  expect(rows.slice(2).map((row) => row.value)).toEqual(
    Array(4).fill('まだありません'),
  )
})

test('F28-AC129: Given an empty name and an HTTP website, When saving fails, Then only the name opens and both rows explain the errors', async () => {
  const response = await save([
    ['name', '   '],
    ['website', 'http://example.com'],
  ])
  expect(response.status).toBe(400)
  const page = await response.text()
  const rows = profileRows(page)
  expect(rows.filter((row) => row.open).map((row) => row.id)).toEqual(['name'])
  expect(rows.find((row) => row.id === 'name')?.text).toContain(
    '表示名を入力してください。',
  )
  expect(rows.find((row) => row.id === 'website')?.text).toContain(
    'https:// で始まる URL だけ使えます。',
  )
})

test.each([
  ['https://example.com/', 'example.com'],
  ['https://example.com/talks/', 'example.com/talks/'],
  ['https://example.com/?next=/', 'example.com/?next=/'],
])(
  'F28-AC129: Given the website %s, When settings open, Then its line reads %s',
  async (website, read) => {
    await save([
      ...full.filter(([name]) => name !== 'website'),
      ['website', website],
    ])
    const rows = profileRows(await (await get('/settings/profile')).text())
    expect(rows.find((row) => row.id === 'website')?.value).toBe(read)
  },
)

test('F28-AC129: Given a saved profile, When a form with one thing wrong is refused, Then every line still says what is saved, only the fields that differ know it, and the line to mend is open', async () => {
  await save(full)
  const page = await (
    await save([
      ['name', 'Kenta Demo'],
      ['bio', 'Written anew'],
      ['location', 'Tokyo'],
      ['link', 'http://example.com'],
      ['gravatar', '0'],
    ])
  ).text()
  const rows = profileRows(page)
  expect(rows.filter((row) => row.open).map((row) => row.id)).toEqual(['links'])
  expect(rows.slice(1).map((row) => row.value)).toEqual([
    'Kenta Demo',
    'I write slides.',
    'Tokyo',
    'example.com/me',
    'bsky.app/profile/kenta、github.com/kenta',
  ])
  expect(page).toMatch(
    /<input[^>]*data-saved="https:\/\/example.com\/me"[^>]*name="website"/,
  )
  const [tick] = /<input[^>]*id="profile-gravatar"[^>]*>/.exec(page)!
  expect(tick).toContain('data-saved="on"')
  expect(tick).not.toContain('checked')
  expect(page).toMatch(
    /<textarea[^>]*data-saved="I write slides."[^>]*name="bio"[^>]*>\s*Written anew/,
  )
  expect(page).not.toMatch(/data-saved="(Tokyo|Kenta Demo)"/)
})

test('F28-AC129: Given a bio of two lines, When a refused form sends it as a browser writes the ends of lines, Then it is not taken for another', async () => {
  await save([...full, ['bio', 'One\r\nTwo']])
  await db.update(profiles).set({ bio: 'One\nTwo' })
  const page = await (
    await save([
      ['name', ''],
      ['bio', 'One\r\nTwo'],
    ])
  ).text()
  const [bio] = /<textarea[^>]*name="bio"[^>]*>/.exec(page)!
  expect(bio).not.toContain('data-saved')
})
