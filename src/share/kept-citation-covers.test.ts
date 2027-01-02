import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { keepCover } from '../covers/test-kept-cover'
import { citations } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { withoutBfMarks } from '../site/test-bf-marks'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
  TRANSLATED_COVER_SHOTS: 'on',
  TRANSLATION_LIMITS: {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 100,
    authorMonthlyBudgetUnits: 10,
    unitsPerMillionChars: 100,
    authorWindowSeconds: 60,
    authorPagesPerWindow: 10,
    maxSentences: 10,
    maxSentenceChars: 100,
    maxTotalChars: 1000,
  },
} as unknown as Env

let owner: string
let mine: string
beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  await signIn(env, 'reader', { id: INVITED_ID })
  mine = await seedPublic(db, 'mine', 1, '私の話')
  const reply = await seedPublic(db, 'reply', 2, '返事', INVITED_ID)
  await seedPublic(db, 'source', 3, '元の話', INVITED_ID)
  // The cover of the third is not there yet.
  await keepCover(env, 'reply', reply, 'en')
  await drizzle(db)
    .insert(citations)
    .values([
      { deployment_id: reply, target_handle: 'owner', target_slug: 'mine' },
      { deployment_id: mine, target_handle: 'reader', target_slug: 'source' },
      { deployment_id: mine, target_handle: 'reader', target_slug: 'reply' },
    ])
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  const meetingUrl = 'https://meetup.connpass.com/event/1/'
  await addExternalTalk(db, {
    communityId: 1,
    addedBy: OWNER_ID,
    now: 20,
    meetingUrl,
    url: 'https://talks.openwebconf.org/current',
    title: 'Talk',
    presenter: '',
    playerUrl: null,
  })
  for (const deckId of ['reply', 'source'])
    await seedTalkLink(db, {
      deckId,
      url: meetingUrl,
      title: 'Meetup #1',
      owner: INVITED_ID,
    })
})
afterAll(() => platform.dispose())

/** Each cover there, with the language that it is in where that is not its own. */
async function covers(path: string, lang: 'ja' | 'en') {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: { Cookie: `${owner}; language=${lang}` },
    }),
    env,
  )
  expect(response.status).toBe(200)
  const text = await response.text()
  const html = path.startsWith('/api/')
    ? (JSON.parse(text) as { html: string }).html
    : text
  const faces = withoutBfMarks(html).match(
    /<span class="deck-cover"[^>]*>.*?<img [^>]*>/gs,
  )
  return (faces ?? [])
    .map((face) => {
      const name = /class="deck-cover-name"[^>]*>([^<]*)</.exec(face)?.[1]
      const small =
        /\bsrc="\/covers\/small\/480\/(?:(\w+)\/)?[\da-f-]{36}\.webp"/
      const cover = small.exec(face)
      expect(cover, face).not.toBeNull()
      return [name, cover![1]]
    })
    .sort()
}

const LANGUAGE = { 返事: 'en', 元の話: undefined }
test.each<[string, () => string, (keyof typeof LANGUAGE)[]]>([
  ['those that cite the slides of an author', () => '/@owner/cited', ['返事']],
  ['those that an author cites', () => '/@owner/citing', ['元の話', '返事']],
  [
    'what stands under slides',
    () => `/api/viewer-lists/owner/mine?version=${mine}`,
    // The second cites the slides, too.
    ['元の話', '返事', '返事'],
  ],
  [
    'what is related to slides elsewhere',
    () => '/view/talks.openwebconf.org/current',
    ['元の話', '返事'],
  ],
])(
  'F50-AC317: Given two slides, the cover of one kept in English, When a reader in English opens %s, Then that one is in English from the start, and for a reader in Japanese none is',
  async (_, path, names) => {
    expect(await covers(path(), 'en')).toStrictEqual(
      names.map((name) => [name, LANGUAGE[name]]),
    )
    expect(await covers(path(), 'ja')).toStrictEqual(
      names.map((name) => [name, undefined]),
    )
  },
)

test('F50-AC317: Given slides whose author looks at them ahead, When what stands under them is asked for, Then the covers there are in their own words', async () => {
  const path = `/api/viewer-lists/owner/mine?version=${mine}&preview=1`
  expect(await covers(path, 'en')).toStrictEqual(
    ['元の話', '返事', '返事'].map((name) => [name, undefined]),
  )
})
