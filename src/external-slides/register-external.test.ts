import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { decodeHTML } from 'entities'
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import * as discovery from '../communities/external-oembed-client'
import { decks, externalSlides } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
const db = drizzle(database)
const env = testEnv(platform.env)
let alice = ''
let bob = ''

beforeAll(async () => {
  await applyMigrations(database)
  alice = await signIn(env, 'alice')
  bob = await signIn(env, 'bob', { id: INVITED_ID })
})
beforeEach(() => {
  // Registering reads the document's page; nothing leaves the test.
  vi.spyOn(discovery, 'discoverFrameRefusal').mockResolvedValue(null)
  vi.spyOn(discovery, 'discoverExternalPage').mockResolvedValue(null)
})
afterAll(() => platform.dispose())

/** Submits the upload page's URL form; answers where it leads. */
async function register(cookie: string, url: string) {
  const response = await server.fetch(
    new Request(`${TEST_ORIGIN}/my/slides/register-external`, {
      method: 'POST',
      headers: { Cookie: cookie, Origin: TEST_ORIGIN },
      body: new URLSearchParams({ url }),
    }),
    env,
  )
  expect(response.status).toBe(303)
  return response.headers.get('Location') ?? ''
}

const decksOf = (owner: string) =>
  db.select({ id: decks.id }).from(decks).where(eq(decks.owner_user_id, owner))

test.each([
  'https://speakerdeck.com/kfly8/perlnosheng-kinokori-yapc-fukuoka-2025',
  'https://www.docswell.com/s/kfly8/ZQ1X7P-yapc-talk',
])(
  'F47-AC43: Given %s registered by an author, When the same author and another one submit it with only a query added on the page, Then the author is sent to the existing edit page and the other sees the refusal with the dispute link',
  async (url) => {
    const first = await register(alice, url)
    expect(first).toMatch(/^\/my\/slides\/external-/u)
    const mine = await decksOf(OWNER_ID)

    expect(await register(alice, `${url}?slide=2&ref=x`)).toBe(first)
    expect(await register(alice, `${url}?ref=x`)).toBe(first)
    expect(await decksOf(OWNER_ID)).toEqual(mine)

    const theirs = await decksOf(INVITED_ID)
    const refused = await register(bob, `${url}?slide=2`)
    const claim = first.slice('/my/slides/external-'.length)
    expect(refused).toBe(
      `/my/slides?registration=claimed&claim=${encodeURIComponent(claim)}`,
    )
    expect(await decksOf(INVITED_ID)).toEqual(theirs)
    const page = await server.fetch(
      new Request(new URL(refused, TEST_ORIGIN), { headers: { Cookie: bob } }),
      env,
    )
    const html = decodeHTML(await page.text())
    expect(html).toContain('この資料は、ほかの作者がすでに登録しています。')
    expect(html).toContain(`/reports/authorship/${claim}`)
    // One claim for the document, under the form without the query.
    const claims = (
      await db
        .select({
          source: externalSlides.source_url,
          normalized: externalSlides.normalized_url,
        })
        .from(externalSlides)
    ).filter((row) => row.source.startsWith(url))
    expect(claims).toEqual([
      {
        source: url,
        normalized: url.replace('://www.', '://'),
      },
    ])
  },
)
