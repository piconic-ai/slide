import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  INVITED_ID,
  OWNER_ID,
  seedDeck,
  seedPublic,
  signIn,
  testEnv,
  TEST_ORIGIN,
} from '../publication/test-support'
import { listPosters } from '../site/home-gatherings-store'
import { gatheringSlides } from '../links/test-gathering-page'
import { compactCardNames } from '../site/test-compact-cards'
import { postersOf } from '../site/test-posters'
import { seedCommunity, seedTalkLink } from './test-communities'
import { addExternalTalk, listManagedMeetingTalks } from './external-talk-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const database = env.DB
const meeting = 'https://meet.example/show'
const event = 'https://group.connpass.com/event/321/'
const key = 'https://slides.example/keynote'
const canonical = '/@bob/slides.example/keynote'
let admin = ''
beforeAll(async () => {
  await applyMigrations(database)
  admin = await signIn(env, 'alice')
  await signIn(env, 'bob', { id: INVITED_ID })
  await seedCommunity(database, {
    id: 1,
    handle: 'organizers',
    links: ['https://meet.example/', 'https://group.connpass.com/'],
  })
  for (const meetingUrl of [meeting, event]) {
    expect(
      await addExternalTalk(database, {
        communityId: 1,
        meetingUrl,
        url: 'http://WWW.SLIDES.example/keynote/?utm_source=meet',
        title: 'Curated title',
        presenter: 'Curated speaker',
        playerUrl: null,
        addedBy: '722500',
        now: 10,
      }),
    ).toMatchObject({ kind: 'added' })
  }
  // With another slide at each, both are posters of the top page.
  await seedPublic(database, 'beside', 5, 'Beside', OWNER_ID)
  for (const url of [meeting, event])
    await seedTalkLink(database, {
      deckId: 'beside',
      url,
      owner: OWNER_ID,
      kind: url === event ? 'event' : 'other',
    })
})
afterAll(() => platform.dispose())

test('F47-AC20, F47-AC22, F47-AC45: Given a gathering, event and community tab listing one external document, When another author registers, publishes, pauses and deletes it, Then all three show the organizer row except while the slide is public, and the two gatherings its controls', async () => {
  const pages = [
    '/link/meet.example/show',
    '/link/connpass.com/event/321',
    '/@organizers',
  ]
  const curated = await database
    .prepare('SELECT id FROM external_talks WHERE normalized_url=? ORDER BY id')
    .bind(key)
    .all<{ id: number }>()
  const control = (action: string) =>
    curated.results.map(
      ({ id }) => `/communities/1/external-talks/${id}/${action}`,
    )
  type State = 'curated' | 'author'
  async function expectPage(
    state: State,
    reader: 'anonymous' | 'admin',
    path: string,
  ) {
    const response = await server.fetch(
      new Request(TEST_ORIGIN + path, {
        headers: reader === 'admin' ? { Cookie: admin } : undefined,
      }),
      env,
    )
    const at = `${reader} ${path}`
    expect(response.status, at).toBe(200)
    const html = await response.text()
    expect(html.includes('Curated title'), at).toBe(state === 'curated')
    expect(html.includes('Author keynote'), at).toBe(state === 'author')
    expect(html.includes('href="' + canonical + '"'), at).toBe(
      state === 'author',
    )
    if (path === '/@organizers') {
      // The slide is on the poster of both meetings, which has no controls.
      const shown = state === 'author' ? 'Author keynote' : 'Curated title'
      expect(
        postersOf(html).map(
          ({ slides }) => slides.filter(({ name }) => name === shown).length,
        ),
        at,
      ).toEqual([1, 1])
      expect(html, at).not.toMatch(/external-talks\/\d/)
      return
    }
    expect(html.includes('Curated speaker'), at).toBe(state === 'curated')
    // The organizer edits its own row; a replaced row can still be taken off.
    expect(
      control('edit').some((control) => html.includes(control)),
      at,
    ).toBe(reader === 'admin' && state === 'curated')
    expect(
      control('remove').some((control) => html.includes(control)),
      at,
    ).toBe(reader === 'admin')
    if (state === 'curated') return
    const keynotes = gatheringSlides(html).filter(
      ({ name }) => name === 'Author keynote',
    )
    // The same deck is associated with the meeting by URL and related link.
    expect(keynotes, at).toEqual([
      expect.objectContaining({
        cover: null,
        by: { name: '@bob', href: '/@bob' },
      }),
    ])
  }
  async function expectRows(state: State) {
    const { posters } = await listPosters(database, null, {
      limit: 12,
      after: null,
    })
    for (const href of pages.slice(0, 2))
      expect(
        posters
          .find((poster) => poster.href === href)
          ?.slides.map(({ title }) => title)
          .toSorted(),
        href,
      ).toEqual([
        state === 'author' ? 'Author keynote' : 'Beside',
        state === 'author' ? 'Beside' : 'Curated title',
      ])
    for (const reader of ['anonymous', 'admin'] as const)
      for (const path of pages) await expectPage(state, reader, path)
  }
  await expectRows('curated')
  await seedDeck(database, 'claim', INVITED_ID)
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title) VALUES (?,?,?,?)',
    )
    .bind('claim', key, key, 'Author keynote')
    .run()
  await expectRows('curated')
  for (const address of [event, meeting])
    await seedTalkLink(database, {
      deckId: 'claim',
      url: address,
      owner: INVITED_ID,
      kind: address === event ? 'event' : 'other',
    })
  expect(
    await listManagedMeetingTalks(database, 1, '722500', meeting),
  ).toHaveLength(1)
  for (const value of [11, null, 13]) {
    await database
      .prepare('UPDATE external_slides SET published_at=? WHERE deck_id=?')
      .bind(value, 'claim')
      .run()
    await expectRows(value === null ? 'curated' : 'author')
  }
  await database
    .prepare('UPDATE decks SET deleted_at=14 WHERE id=?')
    .bind('claim')
    .run()
  await expectRows('curated')
})

test('F47-AC20: Given an attributed listing, When a reader or operator excludes its author or slide, Then neither the card nor the original listing appears', async () => {
  const address = 'https://meet.example/permissions'
  const source = 'https://slides.example/safe'
  await seedDeck(database, 'permissions')
  const saved = await addExternalTalk(database, {
    communityId: 1,
    meetingUrl: address,
    url: source,
    title: 'Old rights title',
    presenter: 'Organizer credit',
    playerUrl: null,
    addedBy: OWNER_ID,
    now: 3,
  })
  expect(saved.kind).toBe('added')
  await database
    .prepare(
      'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,published_at) VALUES (?,?,?,?,?)',
    )
    .bind('permissions', source, source, 'Current rights title', 3)
    .run()
  const reader = await signIn(env, 'visitor', { id: 'visitor' })
  async function visible(expected: boolean, cookie?: string) {
    for (const path of ['/@organizers', '/link/meet.example/permissions']) {
      const result = await server.fetch(
        new Request(TEST_ORIGIN + path, {
          headers: cookie ? { Cookie: cookie } : undefined,
        }),
        env,
      )
      const body = await result.text()
      expect(body.includes('Current rights title'), path).toBe(expected)
      expect(body, path).not.toContain('Old rights title')
    }
  }
  await visible(true)
  for (const [table, from, to] of [
    ['mutes', 'muter_user_id', 'muted_user_id'],
    ['blocks', 'blocker_user_id', 'blocked_user_id'],
  ]) {
    await database
      .prepare(`INSERT INTO ${table} (${from},${to},created_at) VALUES (?,?,1)`)
      .bind('visitor', OWNER_ID)
      .run()
    await visible(false, reader)
    await visible(true)
    await database
      .prepare(`DELETE FROM ${table} WHERE ${from} = ?`)
      .bind('visitor')
      .run()
  }
  await database
    .prepare(
      "UPDATE decks SET hidden_at=10,hidden_reason='hidden',hidden_by='operator' WHERE id='permissions'",
    )
    .run()
  await visible(false)
  await database
    .prepare(
      "UPDATE decks SET hidden_at=NULL,hidden_reason=NULL,hidden_by=NULL WHERE id='permissions'",
    )
    .run()
  await database
    .prepare(
      "INSERT INTO suspensions (user_id,reason,suspended_at,suspended_by) VALUES (?,'test',1,'operator')",
    )
    .bind(OWNER_ID)
    .run()
  await visible(false)
  await database
    .prepare('DELETE FROM suspensions WHERE user_id=?')
    .bind(OWNER_ID)
    .run()
  await database
    .prepare('UPDATE external_talks SET hidden_at=10 WHERE normalized_url=?')
    .bind(source)
    .run()
  await visible(false)
})

test('F47-AC20: Given many claimed rows, When readers open a meeting, Then the cards stay in publication order and the number of D1 statements stays constant', async () => {
  const address = 'https://meet.example/batch'
  await seedPublic(database, 'hosted-in-batch', 3, 'Hosted in batch')
  await seedTalkLink(database, {
    deckId: 'hosted-in-batch',
    url: address,
    kind: 'other',
  })
  async function add(number: number) {
    const id = 'batch-' + number
    const url = 'https://slides.example/' + id
    await seedDeck(database, id)
    expect(
      (
        await addExternalTalk(database, {
          communityId: 1,
          meetingUrl: address,
          url,
          title: 'Curated ' + number,
          presenter: 'Organizer',
          playerUrl: null,
          addedBy: OWNER_ID,
          now: 1,
        })
      ).kind,
    ).toBe('added')
    await database
      .prepare(
        'INSERT INTO external_slides (deck_id,source_url,normalized_url,title,published_at) VALUES (?,?,?,?,?)',
      )
      .bind(id, url, url, id, number)
      .run()
  }
  const open = async () => {
    let reads = 0
    const counted = new Proxy(database, {
      get(target, key, receiver) {
        // The request entry opens a session (F51); keep its queries here.
        if (key === 'withSession') return () => receiver
        if (key === 'prepare')
          return (sql: string) => {
            reads++
            return target.prepare(sql)
          }
        return Reflect.get(target, key, target)
      },
    })
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/link/meet.example/batch'),
      { ...env, DB: counted },
    )
    return { reads, names: compactCardNames(await response.text()) }
  }
  await add(1)
  const before = await open()
  expect(before.names).toEqual(['Hosted in batch', 'batch-1'])
  await add(4)
  await add(5)
  const after = await open()
  expect(after.names).toEqual([
    'batch-5',
    'batch-4',
    'Hosted in batch',
    'batch-1',
  ])
  expect(before.reads).toBeGreaterThan(0)
  expect(after.reads).toBe(before.reads)

  for (const n of [6, 7, 8, 9]) await add(n)
  const community = await server.fetch(
    new Request(TEST_ORIGIN + '/@organizers'),
    env,
  )
  const poster = postersOf(await community.text()).find(
    ({ href }) => href === '/link/meet.example/batch',
  )
  expect(poster?.slides.map(({ name }) => name)).toEqual([
    ...[9, 8, 7, 6, 5, 4].map((n) => 'batch-' + n),
    'Hosted in batch',
    'batch-1',
  ])
})
