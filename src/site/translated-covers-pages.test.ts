import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeployment,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
let cookie = ''

beforeAll(async () => {
  await applyMigrations(db)
  cookie = await signIn(env)
  await seedCommunity(db, {
    id: 5,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  await seedPublic(db, 'sky', 1, '空')
  const meetingUrl = 'https://meetup.connpass.com/event/1/'
  await seedTalkLink(db, { deckId: 'sky', url: meetingUrl })
  await addExternalTalk(db, {
    communityId: 5,
    meetingUrl,
    url: 'https://slides.example/notes',
    title: 'Notes',
    presenter: '',
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 600,
  })
})
afterAll(() => platform.dispose())

/** The languages that a page has its covers in, of each part that sees to it. */
async function languages(path: string, flag = 'on', status = 200) {
  const bindings = Object.assign(
    { ...env },
    {
      CONTENT_ORIGIN: 'https://content.example',
      TRANSLATED_COVER_SHOTS: flag,
      TRANSLATION_LIMITS: {
        uncheckedSentencesAccepted: true,
        monthlyBudgetUnits: 1000,
        authorMonthlyBudgetUnits: 1000,
        unitsPerMillionChars: 100,
        authorWindowSeconds: 3600,
        authorPagesPerWindow: 100,
        maxSentences: 50,
        maxSentenceChars: 200,
        maxTotalChars: 2000,
      },
    },
  )
  const headers = { 'Accept-Language': 'en', Cookie: cookie }
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, { headers }),
    bindings,
  )
  expect(response.status, path).toBe(status)
  const [main] = DomUtils.getElementsByTagName(
    'main',
    parseDocument(await response.text()),
  )
  return DomUtils.findAll(
    ({ attribs }) => !!attribs['bf-s']?.startsWith('TranslatedImages_'),
    [main!],
  ).map(({ attribs }) => JSON.parse(attribs['bf-p']).language)
}

test.each([
  '/',
  '/link/connpass.com/event/1',
  '/@owner',
  '/@owner/communities',
  '/@owner/cited',
  '/@meetup',
  '/@meetup/slides',
  '/@owner/sky',
  '/view/slides.example/notes',
  '/my/activity',
])(
  'F50-AC295: Given %s, which lists slides, When a reader of English opens it, Then one part of it sees to all its covers, in English, and none where such covers are not taken',
  async (path) => {
    expect(await languages(path)).toEqual(['en'])
    expect(await languages(path, '')).toEqual([])
  },
)

test('F50-AC295: Given pages that list people or nothing, and two where authors look after their own slides, When they are opened, Then nothing on them asks for other covers', async () => {
  const unpublished = await seedDeployment(db, 'sky')
  for (const path of [
    '/help',
    '/@owner/followers',
    '/@owner/following',
    '/@meetup/followers',
    '/my/slides',
    `/@owner/sky?v=${unpublished}`,
  ])
    expect(await languages(path), path).toEqual([])
  const missing = '/link/connpass.com/event/2'
  expect(await languages(missing, 'on', 404)).toEqual([])
})
