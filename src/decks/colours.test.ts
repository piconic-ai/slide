import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { parseDocument, DomUtils } from 'htmlparser2'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import server from '../app/routes'
import { decks, externalSlides } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  resetTables,
  seedDeck,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { readHomeGeneration } from '../site/home-generation-store'
import { getPlatformProxy } from '../test-platform'
import { coloursOf, SLIDE_COLOURS } from './slide-colours'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const orm = drizzle(env.DB)
let alice = ''
let bob = ''

beforeAll(() => applyMigrations(env.DB))
beforeEach(async () => {
  await resetTables(env.DB)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
  await seedPublic(env.DB, 'talk', 5, 'Talk')
})
afterAll(() => platform.dispose())

const send = (
  colours: string | readonly string[] | null,
  { cookie = alice, slug = 'talk', headers = {} } = {},
) =>
  server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/${slug}/colours`, {
      method: 'POST',
      headers: {
        Cookie: cookie,
        Origin: TEST_ORIGIN,
        Accept: 'application/json',
        ...headers,
      },
      body: new URLSearchParams(
        [colours ?? []].flat().map((value) => ['colours', value]),
      ),
    }),
    env,
  )
const kept = async (id = 'talk') =>
  (await orm.select().from(decks).where(eq(decks.id, id)).get())?.colours
const editPage = async (slug = 'talk', lang = 'ja') => {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/${slug}?lang=${lang}`, {
      headers: { Cookie: alice },
    }),
    env,
  )
  expect(response.status).toBe(200)
  return response.text()
}

/** The choices of the page: their names, and which one is made. */
async function choices(slug?: string, lang?: string) {
  const document = parseDocument(await editPage(slug, lang))
  const frame = DomUtils.getElementById('colours', document)!
  const radios = DomUtils.getElementsByTagName('input', frame)
  return {
    legend: DomUtils.textContent(
      DomUtils.getElementsByTagName('legend', frame),
    ).trim(),
    names: DomUtils.getElements({ class: 'colour-name' }, frame, true, 100).map(
      (name) => DomUtils.textContent(name).trim(),
    ),
    values: radios.map(({ attribs }) => attribs.value),
    made: radios
      .filter(({ attribs }) => 'checked' in attribs)
      .map(({ attribs }) => attribs.value),
    covers: DomUtils.getElementsByTagName('img', frame).map(
      ({ attribs }) => attribs.src,
    ),
    titles: DomUtils.getElements(
      { class: 'slide-title' },
      frame,
      true,
      100,
    ).map((title) => DomUtils.textContent(title).trim()),
  }
}

test.each([
  ['ja', '色', ['レモンソーダ', 'さくらもち', 'ブルーベリー']],
  ['en', 'Colors', ['Lemon soda', 'Sakura mochi', 'Blueberry']],
] as const)(
  'F52-AC6, F52-AC16: Given a slide whose author chose nothing, When its page opens in %s, Then every colour is there by name around the cover of the slide, and the one it has is chosen',
  async (lang, legend, [first, second, last]) => {
    const found = await choices('talk', lang)
    expect(found.legend).toBe(legend)
    expect(found.values).toEqual(SLIDE_COLOURS)
    expect(found.names).toHaveLength(12)
    expect(new Set(found.names).size).toBe(12)
    expect(found.names.slice(0, 2)).toEqual([first, second])
    expect(found.names.at(-1)).toBe(last)
    expect(found.made).toEqual([coloursOf('talk')])
    expect(found.covers).toHaveLength(12)
    expect([...new Set(found.covers)]).toEqual([
      expect.stringMatching(/^\/covers\/[0-9a-f-]{36}\.jpg$/),
    ])
  },
)

test('F52-AC16: Given a slide that is not public yet, When its page opens, Then its title stands in place of the cover, which nobody is given yet', async () => {
  await seedDeck(env.DB, 'not-yet')
  await seedDeployment(env.DB, 'not-yet')
  const found = await choices('not-yet')
  expect(found.covers).toEqual([])
  expect(found.titles).toEqual(Array(12).fill('not-yet'))
})

test('F52-AC2: Given a public slide, When its author chooses colours, Then they are kept, its page has them for anyone, the editing page has them chosen, and the shared top page is made anew just once', async () => {
  const before = await readHomeGeneration(env.DB)
  const response = await send('grape')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ colours: 'grape' })
  expect(response.headers.get('Cache-Control')).toContain('no-store')
  expect(await kept()).toBe('grape')
  expect((await choices()).made).toEqual(['grape'])
  const seen = await server.fetch(
    new Request(`${TEST_ORIGIN}/@alice/talk`),
    env,
  )
  expect(await seen.text()).toContain('<body data-colours="grape">')
  const after = await readHomeGeneration(env.DB)
  expect(parseInt(after!, 10)).toBe(parseInt(before!, 10) + 1)
  await send('grape')
  expect(await readHomeGeneration(env.DB)).toBe(after)
})

test('F52-AC2, F52-AC4: Given a slide its author registered from another site, When they choose colours, Then it has them in place of those of its address', async () => {
  await seedDeck(env.DB, 'elsewhere')
  await orm.insert(externalSlides).values({
    deck_id: 'elsewhere',
    source_url: 'https://slides.example/talk',
    normalized_url: 'https://slides.example/talk',
    title: 'Elsewhere',
    published_at: 1,
  })
  const own = await choices('elsewhere')
  expect(own.made).toEqual([coloursOf('https://slides.example/talk')])
  expect(own.covers).toEqual([])
  await send('choco-mint', { slug: 'elsewhere' })
  expect((await choices('elsewhere')).made).toEqual(['choco-mint'])
})

test('F52-AC8: Given someone else, a visitor or a page of another site, When they send colours for a slide, Then it keeps the ones it has', async () => {
  await send('matcha')
  expect((await send('grape', { cookie: bob })).status).toBe(404)
  expect((await send('grape', { cookie: '' })).status).toBe(401)
  expect(
    (await send('grape', { headers: { Origin: 'https://evil.example' } }))
      .status,
  ).toBe(403)
  expect(await kept()).toBe('matcha')
})

test('Given a slide of the same name of each author, When one of them chooses colours, Then only theirs changes', async () => {
  await seedPublic(env.DB, 'other', 6, 'Other', INVITED_ID, 'talk')
  await send('grape', { cookie: bob })
  expect(await kept('other')).toBe('grape')
  expect(await kept('talk')).toBeNull()
})

test('Given a slide that is gone, When its author sends colours, Then nothing is found, and the top page stays as it is', async () => {
  await orm
    .update(decks)
    .set({ deleted_at: 9, public_deployment_id: null })
    .where(eq(decks.id, 'talk'))
  const before = await readHomeGeneration(env.DB)
  expect((await send('grape')).status).toBe(404)
  expect(await readHomeGeneration(env.DB)).toBe(before)
})

test.each([[null], [''], ['Matcha'], ['vanilla'], [['grape', 'matcha']]])(
  'F52-AC9: Given %j in place of a colour, When the author sends it, Then it is refused, with and without a script, and the slide keeps its colour',
  async (colours) => {
    await send('ramune')
    const answer = await send(colours)
    expect(answer.status).toBe(400)
    expect(await answer.json()).toEqual({ error: 'unknown_colours' })
    const form = await send(colours, { headers: { Accept: 'text/html' } })
    expect(form.status).toBe(303)
    expect(await kept()).toBe('ramune')
  },
)

test('F52-AC10: Given a form sent without a script, When a colour is chosen, Then the author is back at the colours of the slide, with that one chosen', async () => {
  const response = await send('hojicha', { headers: { Accept: 'text/html' } })
  expect(response.status).toBe(303)
  expect(response.headers.get('Location')).toBe(
    '/my/slides/talk?item=colours#colours',
  )
  expect((await choices()).made).toEqual(['hojicha'])
})
