import { withoutBfMarks } from '../site/test-bf-marks'
import { DomUtils, parseDocument } from 'htmlparser2'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { communities, events } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { gatheringHead } from '../links/test-gathering-page'
import { chunkTypes, png, withPngText } from '../profile/test-picture'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { imageKey } from './image-policy'
import { listCommunityLinks } from './store'
import {
  resetCommunities,
  seedCommunity,
  seedTalkLink,
} from './test-communities'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const bucket = platform.env.UPLOADS
const orm = drizzle(db)
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

const ID = 41
let owner = ''
let bob = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetCommunities(db)
  await bucket.delete([imageKey(ID, 'logo'), imageKey(ID, 'cover')])
  owner = await signIn(env)
  bob = await signIn(env, 'bob', { id: '2' })
  await seedCommunity(db, {
    id: ID,
    handle: 'kanagawapm',
    name: 'Kanagawa.pm',
    links: ['https://kanagawapm.connpass.com/'],
    creator: OWNER_ID,
  })
})
afterAll(() => platform.dispose())

const request = (path: string, init: RequestInit = {}, cookie = owner) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      ...init,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(init.method === 'POST' ? { Origin: TEST_ORIGIN } : {}),
        ...init.headers,
      },
    }),
    env,
  )
const postForm = (
  path: string,
  fields: ReadonlyArray<readonly [string, string]>,
  cookie = owner,
) =>
  request(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields.map(([k, v]) => [k, v])).toString(),
    },
    cookie,
  )
const upload = (
  image: 'logo' | 'cover',
  bytes: Uint8Array,
  cookie = owner,
  name = 'picture.png',
) => {
  const form = new FormData()
  form.append(
    'image',
    new File([new Uint8Array(bytes)], name, { type: 'image/png' }),
  )
  return request(
    `/communities/${ID}/${image}`,
    { method: 'POST', body: form },
    cookie,
  )
}
const flat = async (response: Response) =>
  (await response.text()).replace(/\s+/g, ' ')
const save = (
  fields: ReadonlyArray<readonly [string, string]>,
  cookie = owner,
) => postForm(`/communities/${ID}/edit`, fields, cookie)
const fullForm = (over: Record<string, string> = {}) =>
  [
    ['name', over.name ?? 'Kanagawa.pm 2'],
    ['description', over.description ?? 'Perl の勉強会'],
    ['link', over.link ?? 'https://kanagawapm.connpass.com/'],
    ['site', over.site ?? 'https://kanagawa.pm/'],
    ['site', ''],
    ['site', ''],
  ] as const
/** The lines of the page that open in place: whether each is open, and what it says. */
const linesOf = (html: string) =>
  DomUtils.findAll(
    (el) => el.name === 'details' && el.attribs.class === 'edit-item',
    parseDocument(html).children,
  ).map((line) => {
    const [value] = DomUtils.getElementsByClassName('edit-item-value', line)
    return [
      line.attribs.id,
      'open' in line.attribs,
      DomUtils.textContent(value!).trim(),
    ]
  })
const openLines = (html: string) =>
  linesOf(html).flatMap(([id, open]) => (open ? [id] : []))
const fieldOf = (html: string, id: string) =>
  DomUtils.getElementById(id, parseDocument(html).children)!

describe('the editing page', () => {
  test('F30-AC105, F03-AC298: Given a community, When its editing page opens, Then every thing has a line that says what it is now, all of them closed, one opens at a time, and its name leads back', async () => {
    const fresh = await (await request('/@kanagawapm/edit')).text()
    expect(fresh).toMatch(
      /class="back-link" href="\/@kanagawapm">\s*Kanagawa\.pm\s*<\/a>/,
    )
    expect(linesOf(fresh)).toEqual([
      ['logo', false, 'K'],
      ['cover', false, 'まだありません'],
      ['name', false, 'Kanagawa.pm'],
      ['description', false, 'まだありません'],
      ['links', false, 'まだありません'],
      ['gathering', false, 'kanagawapm.connpass.com'],
      ['admins', false, '@owner'],
      ['moderators', false, 'まだいません'],
      ['delete', false, ''],
    ])
    expect(fresh.match(/<details[^>]*name="edit-item"/g)).toHaveLength(9)
    expect(fresh).toMatch(/@kanagawapm\s*<p[^>]*>あとから変えられません。/)
    await save([
      ['name', '<b>K</b>'],
      ['description', 'Perl の勉強会'],
      ['link', 'https://kanagawapm.connpass.com/'],
      ['link', 'https://github.com/kfly8/slide'],
      ['site', 'https://kanagawa.pm/'],
      ['site', 'https://x.com/kanagawapm?ref=1'],
    ])
    await upload('cover', png(1600, 400))
    const written = await (await request('/@kanagawapm/edit?lang=en')).text()
    expect(linesOf(written).slice(0, 6)).toEqual([
      ['logo', false, '<'],
      ['cover', false, ''],
      ['name', false, '<b>K</b>'],
      ['description', false, 'Perl の勉強会'],
      ['links', false, 'kanagawa.pm, x.com/kanagawapm'],
      ['gathering', false, 'kanagawapm.connpass.com, github.com/kfly8/slide'],
    ])
    expect(written).toMatch(/<img[^>]*class="community-cover-mark"/)
  })

  test('F30-AC105: Given a form with two things to mend, When it is refused, Then the first line of them is open, what was typed stays, and every field that differs says what is saved', async () => {
    const response = await save([
      ['name', 'Kanagawa.pm 2'],
      ['description', ''],
      ['link', 'https://connpass.com/'],
      ['site', 'nope'],
    ])
    expect(response.status).toBe(400)
    const body = await response.text()
    expect(openLines(body)).toEqual(['links'])
    expect(body).toContain('保存できませんでした。次の項目を直してください。')
    for (const [id, typed, saved] of [
      ['community-name', 'Kanagawa.pm 2', 'Kanagawa.pm'],
      ['community-site-0', 'nope', ''],
      ['community-site-1', '', undefined],
      [
        'community-link-0',
        'https://connpass.com/',
        'https://kanagawapm.connpass.com/',
      ],
    ])
      expect(fieldOf(body, id!).attribs).toMatchObject({
        value: typed,
        ...(saved === undefined ? {} : { 'data-saved': saved }),
      })
    expect(fieldOf(body, 'community-site-1').attribs).not.toHaveProperty(
      'data-saved',
    )
    expect(fieldOf(body, 'community-description').attribs).not.toHaveProperty(
      'data-saved',
    )
    expect((await orm.select().from(communities).get())?.name).toBe(
      'Kanagawa.pm',
    )
  })

  test('F30-AC39, F30-AC105: Given a browser without scripts, When a link is added, Then the page comes back with its line open, what was typed kept, and nothing saved', async () => {
    const response = await save([...fullForm(), ['add', 'link']])
    expect(response.status).toBe(200)
    const body = await response.text()
    expect(openLines(body)).toEqual(['gathering'])
    expect(body).not.toContain('保存できませんでした。')
    expect(fieldOf(body, 'community-link-1').attribs).not.toHaveProperty(
      'disabled',
    )
    expect(fieldOf(body, 'community-link-2').attribs).toHaveProperty('disabled')
    expect(fieldOf(body, 'community-name').attribs.value).toBe('Kanagawa.pm 2')
    expect((await orm.select().from(communities).get())?.name).toBe(
      'Kanagawa.pm',
    )
  })

  test.each([
    ['saved', null, '保存しました。'],
    ['logo-removed', 'logo', 'ロゴを頭文字に戻しました。'],
    ['admin-last', 'admins', '最後の管理者は外れられません。先に'],
    ['delete-mismatch', 'delete', '入力したハンドルが一致しません。'],
  ])(
    'F30-AC105: Given what was just done (%s), When the page comes back, Then its line is open and tells of it, and only what is about the words stands over the lines',
    async (notice, line, words) => {
      const body = await (
        await request(`/@kanagawapm/edit?notice=${notice}`)
      ).text()
      expect(openLines(body)).toEqual(line ? [line] : [])
      const [told, ...more] = DomUtils.findAll(
        (el) => (el.attribs.class ?? '').startsWith('notice-'),
        parseDocument(body).children,
      )
      expect(more).toEqual([])
      expect(DomUtils.textContent(told!)).toContain(words)
      const around = told!.parent as typeof told
      expect(around!.attribs.class).toBe(
        line ? 'edit-item-body' : 'community-form-page community-edit',
      )
    },
  )

  test('F30-AC102: Given an admin, When opening the form directly, Then the initial document links its stylesheet and loads the picker once', async () => {
    const response = await request('/@kanagawapm/edit?lang=en')
    const body = await response.text()
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')?.split(/,\s*/)).toEqual(
      expect.arrayContaining(['private', 'no-store']),
    )
    const head = body.slice(0, body.indexOf('</head>'))
    expect(head).toMatch(
      /<link rel="stylesheet" href="\/components\/assets\/app\.[a-f0-9]{20}\.css"/,
    )
    expect(body).not.toMatch(/<style[\s>]/i)
    expect(
      body.match(/<script[^>]+src="[^"]*AccountPicker\.tsx-[^"]+\.js"/g),
    ).toHaveLength(1)
    expect(body).toContain('<html lang="en">')
  })

  test('F30-AC102: Given an admin, When they save the name, description, other links and links, Then the community shows them', async () => {
    const response = await save([
      ['name', 'Kanagawa.pm 2'],
      ['description', 'Perl の勉強会 https://example.com/'],
      ['link', 'https://kanagawapm.connpass.com/'],
      ['link', 'https://kanagawa.doorkeeper.jp/'],
      ['site', 'https://kanagawa.pm/'],
      ['site', 'https://x.com/kanagawapm'],
      ['site', ''],
    ])
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe(
      '/@kanagawapm/edit?notice=saved',
    )
    const page = await flat(await request('/@kanagawapm'))
    expect(page).toMatch(/<h1 [^>]*> ?<span> ?<span>Kanagawa\.pm 2<\/span>/)
    // The description stays plain text: its address is no link (F30-AC37).
    expect(page).toContain('Perl の勉強会 https://example.com/</p>')
    expect(page).not.toContain('href="https://example.com/"')
    expect(page).toContain('href="https://x.com/kanagawapm"')
    expect((await listCommunityLinks(db, ID)).map((l) => l.url)).toEqual([
      'https://kanagawapm.connpass.com/',
      'https://kanagawa.doorkeeper.jp/',
    ])
  })

  test('F30-AC102: Given four other links, When saved, Then the fourth is refused and nothing changes', async () => {
    const response = await save([
      ...fullForm().filter(([k]) => k !== 'site'),
      ['site', 'https://a.example/'],
      ['site', 'https://b.example/'],
      ['site', 'https://c.example/'],
      ['site', 'https://d.example/'],
    ])
    expect(response.status).toBe(400)
    expect(await flat(response)).toContain('ほかのリンクは 3 つまでです。')
    expect((await orm.select().from(communities).get())?.name).toBe(
      'Kanagawa.pm',
    )
  })

  test('F30-AC37: Given a description over 160 characters, When saved, Then the reason shows and the text stays', async () => {
    const long = 'あ'.repeat(161)
    const response = await save(fullForm({ description: long }))
    expect(response.status).toBe(400)
    const body = await flat(response)
    expect(body).toContain('説明は 160 文字までです。')
    expect(body).toContain(long)
  })

  test('F30-AC13: Given a link another community holds, When saved, Then the field names it and nothing changes', async () => {
    await seedCommunity(db, {
      id: 9,
      handle: 'hono',
      links: ['https://hono.connpass.com/'],
    })
    const response = await save(
      fullForm({ link: 'https://hono.connpass.com/' }),
    )
    expect(response.status).toBe(409)
    expect(withoutBfMarks(await flat(response))).toContain(
      'slide.community/@hono</a> がすでに使っています。',
    )
    expect(
      (await orm.select().from(communities).where(eq(communities.id, ID)).get())
        ?.name,
    ).toBe('Kanagawa.pm')
  })

  test('F30-AC70: Given an admin, a person who is not one and someone signed out, When each opens the editing page, Then only the admin can, and only the admin sees "edit"', async () => {
    expect((await request('/@kanagawapm/edit')).status).toBe(200)
    // F36-AC43: the editing page leads to the article on running a community.
    expect(await (await request('/@kanagawapm/edit')).text()).toContain(
      'href="/help/community/community-admins"',
    )
    for (const reader of [bob, '']) {
      const denied = await request('/@kanagawapm/edit?lang=en', {}, reader)
      expect(denied.status).toBe(404)
      expect(denied.headers.get('X-Robots-Tag')).toBe('noindex')
      expect(denied.headers.get('Content-Security-Policy')).toContain(
        "style-src 'self'",
      )
      const body = await denied.text()
      expect(body).toContain('<h1>These slides are not available</h1>')
      expect(body).toContain('data-service-stylesheet')
      expect(body).not.toMatch(/<style\b|Kanagawa\.pm|name="description"/)
    }
    for (const [credential, lang, heading] of [
      [bob, 'en', 'Slides not found'],
      ['', 'ja', 'スライドが見つかりません'],
    ]) {
      const response = await postForm(
        `/communities/${ID}/edit?lang=${lang}`,
        [],
        credential,
      )
      expect(response.status).toBe(404)
      expect(response.headers.get('Cache-Control')).toContain(
        'private, no-store',
      )
      const page = await response.text()
      expect(page).toContain(heading)
      expect(page).toContain('data-service-stylesheet')
      expect(page).not.toContain('<style')
      expect(page).not.toContain('community-moderators')
    }
    expect(await flat(await request('/@kanagawapm', {}, bob))).not.toContain(
      'コミュニティを編集',
    )
    expect(await flat(await request('/@kanagawapm', {}, ''))).not.toContain(
      'コミュニティを編集',
    )
  })

  test.each([
    ['not an admin', () => bob],
    ['signed out', () => ''],
  ])(
    'F30-AC70: Given someone %s, When they send every editing form, Then each is refused and nothing changes',
    async (_who, cookieOf) => {
      const cookie = cookieOf()
      expect(
        (await save(fullForm({ name: 'Taken over' }), cookie)).status,
      ).toBe(404)
      expect((await upload('logo', png(256, 256), cookie)).status).toBe(404)
      expect(
        (await postForm(`/communities/${ID}/logo/remove`, [], cookie)).status,
      ).toBe(404)
      expect(
        (await postForm(`/communities/${ID}/cover/remove`, [], cookie)).status,
      ).toBe(404)
      const row = await orm.select().from(communities).get()
      expect(row).toMatchObject({
        name: 'Kanagawa.pm',
        logo_at: null,
      })
    },
  )
})

describe('the logo and the cover', () => {
  test('F30-AC30: Given a 256 by 256 PNG with text, When it is put up as the logo, Then the logo shows it, without the text, and is served as a PNG', async () => {
    const response = await upload('logo', withPngText(png(256, 256), 'secret'))
    expect(response.status).toBe(303)
    const row = await orm.select().from(communities).get()
    expect(row?.logo_at).toEqual(expect.any(Number))
    const page = await flat(await request('/@kanagawapm'))
    expect(page).toContain(`src="/communities/${ID}/logo?v=${row?.logo_at}"`)
    const served = await request(
      `/communities/${ID}/logo?v=${row?.logo_at}`,
      {},
      '',
    )
    expect(served.status).toBe(200)
    expect(served.headers.get('Content-Type')).toBe('image/png')
    expect(served.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(served.headers.get('Cache-Control')).toContain('immutable')
    expect(
      chunkTypes(new Uint8Array(await served.arrayBuffer())),
    ).not.toContain('tEXt')
  })

  test.each([
    [1600, 400],
    [800, 200],
    [1001, 250],
  ])(
    'F30-AC30: Given a %ix%i PNG, When it is put up as the cover, Then it is kept at 4:1 and shown',
    async (width, height) => {
      expect((await upload('cover', png(width, height))).status).toBe(303)
      const row = await orm.select().from(communities).get()
      const src = `src="/communities/${ID}/cover?v=${row?.cover_at}"`
      expect(await flat(await request('/@kanagawapm'))).toContain(src)
      expect(await flat(await request('/@kanagawapm/edit'))).toContain(src)
    },
  )

  test.each([
    ['a cover wider than 1600', 'cover', () => png(2000, 500)],
    ['a cover that is not 4:1', 'cover', () => png(1600, 900)],
    ['a logo that is not square', 'logo', () => png(256, 200)],
    [
      'a JPEG named .png',
      'logo',
      () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]),
    ],
    [
      'HTML named .png',
      'logo',
      () => new TextEncoder().encode('<html><script>alert(1)</script>'),
    ],
    [
      'a logo PNG over its size',
      'logo',
      () => new Uint8Array(600 * 1024).fill(1),
    ],
    ['nothing at all', 'cover', () => new Uint8Array(0)],
  ] as const)(
    'F30-AC29: Given %s, When it is put up, Then it is refused with the reason and nothing is kept',
    async (_name, image, bytes) => {
      const response = await upload(image, bytes())
      expect(response.status).toBe(400)
      const body = await flat(response)
      expect(body).toContain('画像を受け取れませんでした。')
      expect(openLines(body)).toEqual([image])
      const row = await orm.select().from(communities).get()
      expect(row).toMatchObject({ logo_at: null, cover_at: null })
      expect(await bucket.get(imageKey(ID, image))).toBeNull()
    },
  )

  test('F30-AC101: Given a community without pictures, When its editing page opens, Then there is none to take away, and no color to choose', async () => {
    const page = await flat(await request('/@kanagawapm/edit'))
    expect(page).toContain('画像をアップロード')
    expect(page).not.toMatch(/頭文字に戻す|カバー画像を削除する/)
    expect(page).not.toContain('name="color"')
  })

  test('F30-AC101: Given a logo and a cover, When "back to the initial" and "remove cover image" are pressed, Then the initial shows and the pictures are gone', async () => {
    expect((await upload('logo', png(256, 256))).status).toBe(303)
    expect((await upload('cover', png(1600, 400))).status).toBe(303)
    const all = DomUtils.findAll(
      () => true,
      parseDocument(await flat(await request('/@kanagawapm/edit'))).children,
    )
    for (const [label, image] of [
      ['頭文字に戻す', 'logo'],
      ['カバー画像を削除する', 'cover'],
    ]) {
      const button = all.find(
        (el) =>
          el.name === 'button' && DomUtils.textContent(el).trim() === label,
      )
      const form = all.find(
        (el) => el.name === 'form' && el.attribs.id === button?.attribs.form,
      )
      expect(form?.attribs.action).toBe(`/communities/${ID}/${image}/remove`)
      expect((await postForm(form!.attribs.action!, [])).status).toBe(303)
    }
    const page = await flat(await request('/@kanagawapm'))
    expect(page).not.toContain('class="cover-image"')
    expect(withoutBfMarks(page)).toContain(
      '<span class="community-logo community-logo-48" aria-hidden="true">K<',
    )
    expect(await bucket.get(imageKey(ID, 'logo'))).toBeNull()
    expect((await request(`/communities/${ID}/cover`)).status).toBe(404)
  })

  test('F30-AC29: Given the editing page, When it is drawn, Then each image field is disabled before hydration and belongs to its own upload form', async () => {
    const root = parseDocument(await flat(await request('/@kanagawapm/edit')))
    const fields = DomUtils.findAll(
      (el) => el.name === 'input' && el.attribs.type === 'file',
      root.children,
    )
    expect(
      fields.map((field) => [
        field.attribs.name,
        field.attribs.form,
        field.attribs.accept,
        'disabled' in field.attribs,
      ]),
    ).toEqual([
      ['image', 'community-logo-form', 'image/png,image/jpeg,image/webp', true],
      [
        'image',
        'community-cover-form',
        'image/png,image/jpeg,image/webp',
        true,
      ],
    ])
  })
})

describe('no way to rename an event', () => {
  const eventId = async () =>
    (await orm
      .select()
      .from(events)
      .where(eq(events.key, 'https://connpass.com/event/410635'))
      .get())!.id
  beforeEach(async () => {
    await seedPublic(db, 'talk', 100, 'Talk')
    await seedTalkLink(db, {
      deckId: 'talk',
      url: 'https://kanagawapm.connpass.com/event/410635/',
      title: 'Old name',
    })
  })

  test('F45-AC20: Given an admin of the event’s community, When the editing page opens and a new name is posted, Then there is neither a field nor a way to rename, and the heading stays', async () => {
    const id = await eventId()
    const page = await flat(await request('/@kanagawapm/edit'))
    expect(page).not.toContain('Old name')
    expect(page).not.toContain('/rename')
    const response = await postForm(`/communities/${ID}/events/${id}/rename`, [
      ['name', 'Kanagawa.pm #3'],
    ])
    expect(response.status).toBe(404)
    expect((await orm.select().from(events).get())?.name).not.toBe(
      'Kanagawa.pm #3',
    )
    const shown = await request('/link/connpass.com/event/410635', {}, '')
    expect(gatheringHead(await shown.text()).heading).toBe('Old name')
  })
})
