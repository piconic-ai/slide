import { withoutBfMarks, withoutClientData } from '../site/test-bf-marks'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  resetTables,
  seedDeck,
  seedDeployment,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env

let cookie = ''
beforeAll(() => applyMigrations(db))
beforeEach(async () => {
  await resetTables(db)
  await seedDeck(db, 'talk')
  cookie = await signIn(env)
})
afterAll(() => platform.dispose())

const page = async (lang = 'ja') => {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk?lang=${lang}`, {
      headers: { Cookie: cookie },
    }),
    env,
  )
  expect(response.status).toBe(200)
  return (await response.text()).replace(/\s+/g, ' ')
}
const frameOf = (body: string, name: string) =>
  new RegExp(
    `<(section|details)[^>]*data-deck-frame="${name}"[^>]*>.*?</\\1>`,
  ).exec(body)?.[0] ?? ''

const lookOf = (body: string) =>
  body.slice(
    body.indexOf('data-deck-frame="look"'),
    body.indexOf('class="edit-items"'),
  )

let revision = 0
async function act(fields: Record<string, string>) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk/publication`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        ...fields,
        expectedRevision: String(revision),
      }).toString(),
    }),
    env,
  )
  expect(response.status).toBe(303)
  revision++
}
beforeEach(() => {
  revision = 0
})

test('F03-AC257, F02-AC73 and F36-AC59: Given a received version, When editing, Then the reader view precedes the ordered items and the related pages are inside links', async () => {
  await seedDeployment(db, 'talk')
  const body = await page()
  const order = [...body.matchAll(/data-deck-frame="([a-z-]+)"/g)].map(
    (match) => match[1],
  )
  expect(order).toEqual([
    'look',
    'publication',
    'version',
    'title',
    'description',
    'url',
    'colours',
    'article',
    'links',
    'placed-pages',
    'downloads',
    'delete',
  ])
  expect(frameOf(body, 'links')).toContain('data-deck-frame="placed-pages"')
  for (const [item, path] of [
    ['publication', '/help/slides'],
    ['article', '/help/articles'],
    ['links', '/help/articles/related-links'],
    ['downloads', '/help/account/export-slide'],
  ] as const) {
    const row = frameOf(body, item)
    const mark = `href="${path}"`
    expect(row.split(mark)).toHaveLength(2)
    if (row.startsWith('<details'))
      expect(row.indexOf(mark)).toBeGreaterThan(row.indexOf('</summary>'))
    else
      expect(row.indexOf(mark)).toBeLessThan(
        row.indexOf('class="edit-row-body"'),
      )
  }
  for (const [html, publication, version] of [
    [body, '公開', '新しい版'],
    [await page('en'), 'Publishing', 'New version'],
  ] as const) {
    expect(frameOf(html, 'publication')).toContain(`>${publication}</h2>`)
    expect(frameOf(html, 'version')).toContain(`>${version}</h2>`)
    expect(
      html.match(/<details class="edit-item" name="edit-item"/g),
    ).toHaveLength(7)
  }
})

test('F03-AC256 and F02-AC77: Given a received version, When editing in either language, Then the reader view shows the title and opens that version', async () => {
  const id = await seedDeployment(db, 'talk')
  for (const [body, heading, preview, view] of [
    [await page(), 'スライドの編集', '読む人に見えるところ', '見る'],
    [await page('en'), 'Edit slide', 'What readers see', 'View'],
  ] as const) {
    expect(body).toContain(`<h1>${heading}</h1>`)
    const look = withoutBfMarks(lookOf(body))
    expect(look).toContain(preview)
    expect(look).toMatch(/class="edit-look-title"[^>]*>\s*talk\s*</)
    expect(look).toContain(`href="/@owner/talk?v=${id}"`)
    expect(look).toContain(`>${view}</a>`)
    expect(frameOf(body, 'title')).not.toContain('href="/@owner/talk')
  }
})

const firstRowOf = (body: string) =>
  /<div class="version-line" data-version-row="[^"]+">(.*?)<\/div>/.exec(
    frameOf(body, 'publication'),
  )?.[1] ?? ''

test.each([
  ['draft', 'まだ公開していません', 'Not published yet'],
  ['public', '公開中', 'Public'],
  ['paused', '公開を止めています', 'Publishing is stopped'],
] as const)(
  'F02-AC74: Given a %s slide, When the page opens in either language, Then the first version row has the state tag beside the date',
  async (kind, ja, en) => {
    const id = await seedDeployment(db, 'talk')
    if (kind !== 'draft') await act({ action: 'publish', deploymentId: id })
    if (kind === 'paused') await act({ action: 'pause' })
    const tag = (text: string) =>
      new RegExp(
        `<span class="status-chip status-${kind}"\\s*>\\s*${text}\\s*</span\\s*>\\s*<span class="edit-row-note">[^<]*<time `,
      )
    expect(withoutClientData(firstRowOf(await page()))).toMatch(tag(ja))
    expect(withoutClientData(firstRowOf(await page('en')))).toMatch(tag(en))
  },
)

test.each([
  ['draft', 'unpublished', '公開する'],
  ['public', 'visible', '公開を止める'],
  ['paused', 'stopped', 'もう一度公開する'],
] as const)(
  'F02-AC74 and F02-AC76: Given a %s slide, When the page opens, Then the publication row dates the version, ends with the one button that changes where publication stands, and has no sentence about what readers can do',
  async (kind, name, button) => {
    const id = await seedDeployment(db, 'talk')
    if (kind !== 'draft') await act({ action: 'publish', deploymentId: id })
    if (kind === 'paused') await act({ action: 'pause' })
    const body = await page()
    const row = firstRowOf(body)
    expect(rowsOf(body)).toEqual([name])
    expect(row).toMatch(
      kind === 'paused'
        ? /止める前の版\(<time [^>]+>[^<]+<\/time>\)/
        : /<time [^>]+>[^<]+<\/time>の版/,
    )
    expect(row.match(/<button/g)).toHaveLength(1)
    expect(row).toMatch(
      new RegExp(`>\\s*${button}\\s*</button>\\s*</form>\\s*$`),
    )
    const frame = frameOf(body, 'publication')
    for (const gone of [
      '読者が開けます',
      '読者は開けません',
      'いまはあなただけが見られます',
      '止めると、読者は開けなくなります',
      'pause-note',
    ])
      expect(frame).not.toContain(gone)
  },
)

test('F02-AC74 and F02-AC76: Given publishing was stopped before anything was public, When the page opens, Then the first row is the newest version, not yet published, with "公開する" under the stopped tag', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'pause' })
  const row = firstRowOf(await page())
  expect(row).toContain('</time>の版')
  expect(row).toContain('status-chip status-paused')
  expect(row).toMatch(/>\s*公開する\s*<\/button>/)
  expect(row).toContain(`name="deploymentId" value="${id}"`)
})

test('F02-AC76: Given each state with a newer version, When the page opens, Then no version is offered by two publish buttons', async () => {
  const first = await seedDeployment(db, 'talk')
  await receivedAt(first, 100)
  const second = await seedDeployment(db, 'talk')
  await receivedAt(second, 200)
  const offered = async () =>
    [...(await page()).matchAll(/name="deploymentId" value="([^"]+)"/g)].map(
      (match) => match[1],
    )
  const once = (ids: readonly (string | undefined)[]) =>
    expect(new Set(ids).size).toBe(ids.length)
  once(await offered())
  await act({ action: 'publish', deploymentId: first })
  once(await offered())
  await act({ action: 'pause' })
  const paused = await page()
  once(await offered())
  // Publishing again is its own button; the stopped version has no publish form.
  expect(paused.match(/value="resume"/g)).toHaveLength(1)
  expect(paused).not.toContain(`name="deploymentId" value="${first}"`)
})

test.each(['ja', 'en'] as const)(
  'F02-AC51: Given the help’s article on putting up slides in %s, When it is read, Then it says that stopping takes the slides away from readers and that publishing again opens them at the same URL, without cookie or session',
  async (lang) => {
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}/help/slides/upload?lang=${lang}`),
      env,
    )
    const body = (await response.text())
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
    expect(body).toContain(
      lang === 'ja'
        ? '止めると、読者は開けなくなります。もう一度公開すると、同じ URL で開けます。'
        : 'Readers can no longer open the slides; publish again and they open at the same URL.',
    )
  },
)

test('F02-AC74 and F02-AC8: Given a draft with a received version, When the page opens, Then the slide frame offers "公開する" for that version and names no deployment', async () => {
  const id = await seedDeployment(db, 'talk')
  const frame = frameOf(await page(), 'publication')
  expect(frame).toContain(`name="deploymentId" value="${id}"`)
  expect(frame).toMatch(/>\s*公開する\s*</)
  expect(frame.replace(/<[^>]*>/g, ' ')).not.toMatch(/deployment/i)
})

test.each(['ja', 'en'] as const)(
  'F02-AC79 and F02-AC76: Given a draft with nothing received, When the page opens in %s, Then there are no rows, no tag and no button to publish, only the large drop zone',
  async (lang) => {
    const body = await page(lang)
    expect(body).not.toContain('data-deck-frame="publication"')
    const frame = frameOf(body, 'version')
    expect(frame).not.toContain('version-row')
    expect(frame).not.toContain('status-chip')
    expect(frame).not.toContain('<form')
    expect(frame).toContain('class="drop-zone drop-zone-first"')
    expect(frame).toContain(
      lang === 'ja' ? 'スライドをドロップ' : 'Drop your slides',
    )
  },
)

test('F02-AC79: Given a received version, When the page opens, Then the drop zone is the low one, after the rows', async () => {
  await seedDeployment(db, 'talk')
  const body = await page()
  expect(frameOf(body, 'version')).toContain('class="drop-zone drop-zone-low"')
  expect(body.indexOf('data-version-row')).toBeGreaterThan(0)
  expect(body.indexOf('data-version-row')).toBeLessThan(
    body.indexOf('drop-zone-low'),
  )
})

test.each(['ja', 'en'] as const)(
  'F22-AC62: Given a slide never published, When the page opens in %s, Then the frame is one small row with the slug and opens the field for the end of the URL, and shows no URL and no copy button',
  async (lang) => {
    await seedDeployment(db, 'talk')
    const frame = frameOf(await page(lang), 'url')
    expect(frame).not.toContain('id="share-url"')
    expect(frame).not.toContain('data-copy')
    expect(frame).not.toContain('http://')
    expect(frame).toMatch(
      /<summary><h2 class="edit-item-name">URL<\/h2><div class="edit-item-value">…\/talk<\/div><\/summary>/,
    )
    expect(frame).not.toMatch(/<details[^>]*\sopen/)
    expect(frame).toContain(
      lang === 'ja' ? 'aria-label="URL の末尾"' : 'aria-label="End of the URL"',
    )
    expect(withoutBfMarks(frame)).toMatch(
      /<div class="prefixed-field">\s*<span aria-hidden="true">slide\.example\/@owner\/<\/span>\s*<input\s[^>]*\sid="url-name"[^>]*value="talk"/,
    )
    expect(frame).toContain(
      lang === 'ja' ? '末尾だけ変えられます。' : 'Only the end can be changed',
    )
    expect(frame.replace(/<[^>]*>/g, ' ')).not.toMatch(
      /URL の名前|Name in the URL|slug|共有 URL|Share link/i,
    )
  },
)

test('F22-AC62: Given a slide that was published, When the page opens, Then there is no URL frame at all, and the viewer link is still there', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const body = await page()
  expect(body).not.toContain('data-deck-frame="share-url"')
  expect(body).not.toContain('data-deck-frame="url"')
  expect(body).not.toContain('url-name')
  expect(body).not.toContain('id="share-url"')
  expect(body).toContain('href="/@owner/talk"')
})

test.each([
  ['title', '', 'About', '題名は 1〜200 文字にしてください。'],
  [
    'description',
    'Talk',
    'あ'.repeat(301),
    '説明は 300 文字までにしてください。',
  ],
] as const)(
  'F03-AC258: Given an invalid %s, When saving, Then only the refused field opens with its reason',
  async (field, title, description, reason) => {
    await seedDeployment(db, 'talk')
    const response = await server.fetch(
      new Request(`${TEST_ORIGIN}/my/slides/talk/metadata`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: TEST_ORIGIN },
        body: new URLSearchParams({ title, description }),
      }),
      env,
    )
    expect(response.status).toBe(303)
    const location = `/my/slides/talk?metadata=invalid&item=${field}#${field}`
    expect(response.headers.get('Location')).toBe(location)
    const result = await server.fetch(
      new Request(TEST_ORIGIN + location, { headers: { Cookie: cookie } }),
      env,
    )
    const html = await result.text()
    expect(html).toContain(reason)
    expect(
      [
        ...html.matchAll(
          /<details class="edit-item"[^>]*id="([^"]+)"[^>]*\sopen\b/g,
        ),
      ].map((match) => match[1]),
    ).toEqual([field])
  },
)

test('F22-AC45: Given a slide, When the page opens in either language, Then the delete confirmation is one label naming the end of the URL, with no note under it', async () => {
  await seedDeployment(db, 'talk')
  for (const [lang, label] of [
    ['ja', '確認のため、URL の末尾(<code>talk</code>)を入力してください'],
    ['en', 'To confirm, type the end of the URL (<code>talk</code>)'],
  ] as const) {
    const frame = frameOf(await page(lang), 'delete')
    expect(frame).toContain(label)
    expect(frame).not.toContain('delete-confirm-note')
    expect(frame).not.toMatch(/URL の名前|name in the URL/i)
  }
})

test('F25-AC11: Given a draft and a public slide, When the page opens, Then it has no embed code frame', async () => {
  const id = await seedDeployment(db, 'talk')
  for (const body of [await page(), await page('en')]) {
    expect(body).not.toContain('embed-code')
    expect(body).not.toContain('埋め込みコード')
  }
  await act({ action: 'publish', deploymentId: id })
  const body = await page()
  expect(body).not.toContain('embed-code')
  expect(body).not.toContain('埋め込みコード')
})

test('F02-AC78: Given an outcome to report, When the page opens, Then the notice comes before the rows, and the rows before the drop zone', async () => {
  const id = await seedDeployment(db, 'talk')
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk?result=applied`, {
      headers: { Cookie: cookie },
    }),
    { ...env, CONTENT_ORIGIN: '' } as unknown as Env,
  )
  const frame = await response.text()
  expect(frame).toContain('<h1>スライドの編集</h1><div class="edit-notices">')
  const at = (needle: string) => frame.indexOf(needle)
  expect(at('notice-success')).toBeGreaterThan(-1)
  expect(at('notice-success')).toBeLessThan(at('notice-warning'))
  expect(at('notice-warning')).toBeLessThan(at('data-version-row'))
  expect(at('data-version-row')).toBeLessThan(at('data-drop-zone'))
  expect(frame).toContain(`value="${id}"`)
})

const receivedAt = (id: string, at: number) =>
  db
    .prepare('UPDATE deployments SET ready_at = ? WHERE id = ?')
    .bind(at, id)
    .run()

const rowsOf = (body: string) =>
  [...body.matchAll(/data-version-row="([a-z]+)"/g)].map((match) => match[1])

test.each(['ja', 'en'] as const)(
  'F02-AC8: Given versions in every state, When the page opens in %s, Then no deployment ID, source, receiving state, file count or start time shows',
  async (lang) => {
    const ready = await seedDeployment(db, 'talk')
    await seedDeployment(db, 'talk', 'uploading')
    await seedDeployment(db, 'talk', 'failed')
    await act({ action: 'publish', deploymentId: ready })
    const body = await page(lang)
    const main = /<main[\s\S]*<\/main>/.exec(body)?.[0] ?? ''
    const visible = main.replace(/<[^>]*>/g, ' ')
    expect(main).not.toContain('<table')
    expect(visible).not.toMatch(
      /deployment|出どころ|Sent from|ブラウザ|AI エージェント|受領|受信中|ファイルの数|\d \/ \d|開始|Started|作者限定/,
    )
    expect(visible).not.toContain(ready)
  },
)

test('F02-AC76: Given each state, When the page opens, Then one status chip shows, on the first version row', async () => {
  const id = await seedDeployment(db, 'talk')
  expect((await page()).match(/class="status-chip/g)).toHaveLength(1)
  await act({ action: 'publish', deploymentId: id })
  expect((await page()).match(/class="status-chip/g)).toHaveLength(1)
  await act({ action: 'pause' })
  expect((await page()).match(/class="status-chip/g)).toHaveLength(1)
  expect(firstRowOf(await page())).toContain('class="status-chip')
})

test('F02-AC74: Given a public slide with no newer version, When the page opens, Then the only row is the version readers see', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const body = await page()
  expect(rowsOf(body)).toEqual(['visible'])
  expect(firstRowOf(body)).toContain('</time>の版')
  expect(lookOf(body)).toContain('href="/@owner/talk"')
  expect(body).not.toContain('この版を公開する')
})

test('F02-AC75: Given a public slide, When a newer version is received and then published, Then a second row appears with the publish button, the swap happens, and one row remains', async () => {
  const first = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: first })
  await db
    .prepare('UPDATE deployments SET ready_at = 100 WHERE id = ?')
    .bind(first)
    .run()
  const second = await seedDeployment(db, 'talk')
  await db
    .prepare('UPDATE deployments SET ready_at = 200 WHERE id = ?')
    .bind(second)
    .run()
  const body = await page()
  expect(rowsOf(body)).toEqual(['visible', 'newer'])
  const newer = frameOf(body, 'version')
  expect(newer).toContain(`href="/@owner/talk?v=${second}"`)
  expect(newer).toContain('この版を公開する')
  expect(newer.indexOf('この版を公開する')).toBeLessThan(
    newer.indexOf('data-drop-zone'),
  )
  expect(lookOf(body)).toContain('href="/@owner/talk"')
  expect(body.match(/>\s*見る\s*</g)).toHaveLength(2)
  expect(body.match(/<\/time>の版/g)).toHaveLength(2)
  expect(body).toContain(`name="deploymentId" value="${second}"`)
  await act({ action: 'publish', deploymentId: second })
  const after = await page()
  expect(rowsOf(after)).toEqual(['visible'])
  expect(after).toContain('href="/@owner/talk"')
  expect(after).not.toContain('?v=')
})

test('F02-AC74: Given publishing is stopped with a newer version received, When the page opens, Then the stopped row offers "もう一度公開する" and the newer one "この版を公開する"', async () => {
  const first = await seedDeployment(db, 'talk')
  await receivedAt(first, 100)
  await act({ action: 'publish', deploymentId: first })
  await act({ action: 'pause' })
  await receivedAt(await seedDeployment(db, 'talk'), 200)
  const body = await page()
  const rows = rowsOf(body)
  expect(rows).toEqual(['stopped', 'newer'])
  expect(firstRowOf(body)).toContain('止める前の版(<time ')
  expect(firstRowOf(body)).toMatch(/>\s*もう一度公開する\s*</g)
  expect(frameOf(body, 'version')).toContain('この版を公開する')
})

test('F02-AC74: Given a draft, When the page opens, Then its one row says it is not published and can be published', async () => {
  const id = await seedDeployment(db, 'talk')
  const body = await page()
  expect(rowsOf(body)).toEqual(['unpublished'])
  expect(body).toMatch(/>\s*公開する\s*<\/button>/)
  expect(body).toContain(`name="deploymentId" value="${id}"`)
})

test('F02-AC13: Given a new version, When "この版を公開する" is pressed, Then readers get the new version at the same URL', async () => {
  const first = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: first })
  const second = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: second })
  const row = await db
    .prepare("SELECT public_deployment_id AS id FROM decks WHERE id = 'talk'")
    .first<{ id: string }>()
  expect(row?.id).toBe(second)
})

test('F02-AC16: Given an older version and a newer public one, When the page opens, Then there is no way to roll back', async () => {
  const older = await seedDeployment(db, 'talk')
  await receivedAt(older, 10)
  const newer = await seedDeployment(db, 'talk')
  await receivedAt(newer, 20)
  await act({ action: 'publish', deploymentId: newer })
  for (const body of [await page(), await page('en')]) {
    expect(body).not.toContain(`name="deploymentId" value="${older}"`)
    expect(body).not.toMatch(/差し戻|roll ?back/i)
  }
})

test('F02-AC77 and F02-AC64: Given a received version, When the page opens, Then only the reader view opens the viewer, not the author-only session', async () => {
  const id = await seedDeployment(db, 'talk')
  const body = await page()
  expect(body.match(/href="\/@owner\/talk[?"]/g)).toHaveLength(1)
  expect(body).toContain(`href="/@owner/talk?v=${id}"`)
  expect(body).not.toContain('/preview')
})

test('F02-AC77: Given a public version, When the page opens, Then the reader view opens the viewer as readers see it', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  const body = await page()
  expect(body.match(/href="\/@owner\/talk"/g)).toHaveLength(1)
  expect(body).not.toContain('?v=')
})

test('F02-AC41: Given a public version and a new one, When the page opens, Then the new row opens that version in the viewer', async () => {
  const first = await seedDeployment(db, 'talk')
  await receivedAt(first, 10)
  await act({ action: 'publish', deploymentId: first })
  const second = await seedDeployment(db, 'talk')
  await receivedAt(second, 20)
  const body = await page()
  expect(body).toContain(`href="/@owner/talk?v=${second}"`)
  expect(body).not.toContain(`?v=${first}`)
})

test('F02-AC77: Given a paused slide, When the page opens, Then the reader view opens that version in the viewer', async () => {
  const id = await seedDeployment(db, 'talk')
  await act({ action: 'publish', deploymentId: id })
  await act({ action: 'pause' })
  const body = await page()
  expect(body).toContain(`href="/@owner/talk?v=${id}"`)
})

test('F03-AC256: Given publishing was stopped and a version with other words came after, When the page opens, Then the reader view has the words of the version that "公開" is about', async () => {
  const [stopped, newer] = [
    await seedDeployment(db, 'talk'),
    await seedDeployment(db, 'talk'),
  ]
  for (const [id, title, readyAt] of [
    [stopped, 'As given', 100],
    [newer, 'Written anew', 200],
  ] as const)
    await db
      .prepare(
        'UPDATE deployments SET title = ?, description = ?, original_title = ?, original_description = ?, ready_at = ? WHERE id = ?',
      )
      .bind(title, `${title}, said`, title, `${title}, said`, readyAt, id)
      .run()
  await act({ action: 'publish', deploymentId: stopped })
  await act({ action: 'pause' })
  const body = await page()
  expect(rowsOf(body)).toEqual(['stopped', 'newer'])
  expect(lookOf(body)).toContain('As given, said')
  expect(body).not.toContain('Written anew')
})

test.each([
  ['title', '題名は 1〜200 文字にしてください。'],
  ['description', '説明は 300 文字までにしてください。'],
])(
  'F03-AC258: Given a %s that was refused, When the page comes back, Then its line is open and says why under its field',
  async (field, reason) => {
    await seedDeployment(db, 'talk')
    const response = await server.fetch(
      new Request(
        `${TEST_ORIGIN}/my/slides/talk?metadata=invalid&item=${field}`,
        { headers: { Cookie: cookie } },
      ),
      env,
    )
    const body = await response.text()
    const line = frameOf(body.replace(/\s+/g, ' '), field)
    expect(line).toMatch(/^<details[^>]* open/)
    expect(line).toMatch(
      new RegExp(`id="deck-${field}-error"[^>]*>(?:<!--.*?-->)*${reason}`),
    )
    expect(line).toMatch(
      new RegExp(
        `aria-invalid="true" aria-describedby="deck-${field}-error deck-${field}-note"`,
      ),
    )
    const above = body.slice(
      body.indexOf('class="edit-notices"'),
      body.indexOf('class="edit-columns"'),
    )
    expect(above).not.toContain(reason)
  },
)

test('Given no content domain, When the page opens, Then no row has "見る"', async () => {
  await seedDeployment(db, 'talk')
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/talk`, {
      headers: { Cookie: cookie },
    }),
    { ...env, CONTENT_ORIGIN: '' } as unknown as Env,
  )
  const body = await response.text()
  expect(body).not.toMatch(/>\s*見る\s*</)
  expect(body).not.toContain('/preview')
})

test.each(['ja', 'en'] as const)(
  'F02-AC80: Given an operator hid public slides, When the page opens in %s, Then the frame says they are hidden, shows no rows and no tag, and offers no button that would be refused, only the drop zone',
  async (lang) => {
    const id = await seedDeployment(db, 'talk')
    await act({ action: 'publish', deploymentId: id })
    await db
      .prepare(
        "UPDATE decks SET hidden_at = 5, hidden_reason = 'spam', hidden_by = 'op' WHERE id = 'talk'",
      )
      .run()
    const body = await page(lang)
    expect(body).not.toContain('data-deck-frame="publication"')
    const frame = frameOf(body, 'version')
    expect(body).toContain(
      lang === 'ja'
        ? '運営がこのスライドを非表示にしています。'
        : 'The operator has hidden these slides.',
    )
    // The notice's own title is styled as a chip; no publication tag shows.
    expect(body).not.toMatch(/status-chip status-(draft|public|paused)/)
    expect(frame).not.toContain('version-row')
    expect(frame).not.toContain('<form')
    // F36-AC42: the notice leads to the article on a hidden slide.
    expect(body).toContain('href="/help/safety/hidden-slide"')
    expect(frame).toContain('class="drop-zone drop-zone-low"')
  },
)

test('F02-AC75: Given X was started before Y but received after it, and Y is public, When the page opens, Then X is the new version', async () => {
  const x = await seedDeployment(db, 'talk')
  const y = await seedDeployment(db, 'talk')
  await db
    .prepare(
      'UPDATE deployments SET created_at = 10, ready_at = 300 WHERE id = ?',
    )
    .bind(x)
    .run()
  await db
    .prepare(
      'UPDATE deployments SET created_at = 20, ready_at = 100 WHERE id = ?',
    )
    .bind(y)
    .run()
  await act({ action: 'publish', deploymentId: y })
  const body = await page()
  expect(rowsOf(body)).toEqual(['visible', 'newer'])
  expect(body).toContain(`name="deploymentId" value="${x}"`)
})

test('F02-AC74: Given a version started on one day and received on the next, When the page opens, Then the row shows the day it was received', async () => {
  const id = await seedDeployment(db, 'talk')
  // 2026-11-19 12:00 UTC started; 2026-11-19 16:00 UTC (20 Nov in Tokyo) received.
  await db
    .prepare('UPDATE deployments SET created_at = ?, ready_at = ? WHERE id = ?')
    .bind(
      Date.UTC(2026, 10, 19, 12) / 1000,
      Date.UTC(2026, 10, 19, 16) / 1000,
      id,
    )
    .run()
  expect(firstRowOf(await page())).toMatch(
    /<time datetime="2026-11-19T16:00:00.000Z">(?:2026年)?11月20日<\/time>の版/,
  )
})
