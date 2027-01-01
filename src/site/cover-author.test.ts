import { drizzle } from 'drizzle-orm/d1'
import { DomUtils, parseDocument } from 'htmlparser2'
import { afterAll, beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { addExternalTalk } from '../communities/external-talk-store'
import { seedCommunity, seedTalkLink } from '../communities/test-communities'
import { profilePictures, profiles } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const env = {
  ...testEnv(platform.env),
  CONTENT_ORIGIN: 'https://content.example',
} as unknown as Env
const MEETING = 'https://meetup.connpass.com/event/1/'

let owner = ''
/** The public version of the slides that others stand under. */
let version = ''
beforeAll(async () => {
  await applyMigrations(db)
  owner = await signIn(env)
  await signIn(env, 'mio', { id: 'mio' })
  await signIn(env, 'sora', { id: 'sora' })
  const orm = drizzle(db)
  await orm.insert(profiles).values([
    { user_id: 'mio', name: 'みお' },
    // Gravatar was asked for this one, and had nothing.
    { user_id: 'sora', name: 'そら', gravatar_at: 1, gravatar_found: 0 },
  ])
  await orm
    .insert(profilePictures)
    .values({ user_id: 'mio', uploaded_at: 5000 })
  await seedCommunity(db, {
    id: 1,
    handle: 'meetup',
    links: ['https://meetup.connpass.com/'],
  })
  for (const [n, slug] of ['first', 'second'].entries()) {
    const id = await seedPublic(db, slug, 100 - n, slug)
    if (n === 0) version = id
  }
  await seedPublic(db, 'pictured', 90, 'pictured', 'mio')
  await seedPublic(db, 'plain', 85, 'plain', 'sora')
  for (const [deckId, by] of [
    ['first', OWNER_ID],
    ['second', OWNER_ID],
    ['pictured', 'mio'],
    ['plain', 'sora'],
  ] as const)
    await seedTalkLink(db, {
      deckId,
      owner: by,
      url: MEETING,
      title: 'Meetup #1',
    })
  for (const [title, presenter] of [
    ['elsewhere', 'nagi'],
    ['nobody', ''],
  ] as const)
    await addExternalTalk(db, {
      communityId: 1,
      meetingUrl: MEETING,
      url: `https://slides.example/${title}`,
      title,
      presenter,
      playerUrl: null,
      addedBy: OWNER_ID,
      now: 600,
    })
  // In no gathering.
  await seedPublic(db, 'alone', 80, 'alone', 'mio')
})
afterAll(() => platform.dispose())

/** What an address answers to the founder of the community. */
async function answer(path: string) {
  const response = await server.fetch(
    new Request(TEST_ORIGIN + path, {
      headers: { Cookie: `${owner}; language=en` },
    }),
    env,
  )
  expect(response.status, path).toBe(200)
  return response.text()
}

/** The face on each cover of a page, by the title of its slide. */
const facesOn = (html: string) =>
  Object.fromEntries(
    DomUtils.findAll(
      ({ attribs }) => attribs.class?.split(' ').includes('slide') ?? false,
      parseDocument(html).children,
    ).map((slide) => {
      const face = DomUtils.findOne(
        ({ attribs }) => attribs.class === 'cover-author',
        slide.children,
      )
      const [picture] = DomUtils.getElementsByTagName('img', face ?? [])
      return [
        slide.attribs['aria-label'],
        face && [face.attribs['data-initial'], picture?.attribs.src ?? null],
      ]
    }),
  )

/** By the handle, for one who chose no name; whether there is a picture is not known. */
const OWNER = ['O', `/avatars/${OWNER_ID}?v=g`]
const MIO = ['み', '/avatars/mio?v=u5000']
const SORA = ['そ', null]
const GATHERED = {
  first: OWNER,
  second: OWNER,
  pictured: MIO,
  plain: SORA,
  elsewhere: ['N', null],
  nobody: null,
}

test.each([
  ['the top page', '/', { ...GATHERED, alone: MIO }],
  ['more posters', '/api/home/posters?at=9999999999&key=-&titles=en', GATHERED],
  ['a gathering', '/link/connpass.com/event/1', GATHERED],
  ['a community', '/@meetup', GATHERED],
  [
    'the slides of a community',
    '/@meetup/slides',
    { first: OWNER, second: OWNER, pictured: MIO, plain: SORA },
  ],
  [
    'the communities of a profile',
    '/@owner/communities',
    { first: OWNER, second: OWNER, pictured: MIO, plain: SORA },
  ],
  [
    'what stands under slides',
    '/api/viewer-lists/owner/first?version=:version',
    { second: OWNER, pictured: MIO, plain: SORA },
  ],
  // All of them are theirs, as the page says already.
  ['a profile', '/@mio', { pictured: null, alone: null }],
])(
  'F03-AC301: Given slides of people with and without a picture, and some from elsewhere, When %s is opened, Then the face of each author stands on the cover',
  async (_, path, faces) => {
    const text = await answer(path.replace(':version', version))
    const html = path.startsWith('/api/')
      ? (JSON.parse(text) as { html: string }).html
      : text
    expect(facesOn(html)).toEqual(faces)
  },
)
