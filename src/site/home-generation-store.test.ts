import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
} from '../publication/test-support'
import {
  addExternalTalk,
  updateExternalTalk,
  updateMeetingTalk,
} from '../communities/external-talk-store'
import { seedCommunity } from '../communities/test-communities'
import { keepShot } from '../covers/kept-shot-store'
import { keepCover } from '../covers/test-kept-cover'
import { translatedImageShotKey } from '../covers/translated-image-shot'
import type { DeckId } from '../decks/deck-id'
import { saveSlideCover } from '../external-slides/cover-store'
import { readHomeGeneration } from './home-generation-store'
import { listNewSlides } from './home-slides-store'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB
const migration = '0079_external_cover.sql'
let current = ''

beforeAll(async () => {
  await applyMigrations(db, { until: migration })
  await db
    .prepare(
      'INSERT INTO accounts (user_id, handle, created_at) VALUES (?, ?, 1)',
    )
    .bind(OWNER_ID, 'author')
    .run()
  current = await seedPublic(db, 'first', 1, 'First')
  await applyMigrations(db, { after: migration })
})
afterAll(() => platform.dispose())

async function generation() {
  const value = await readHomeGeneration(db)
  expect(value).toMatch(/^\d+-[a-f0-9]{32}$/)
  return value!
}

async function changed(query: string, ...values: (string | number)[]) {
  const before = await generation()
  await db
    .prepare(query)
    .bind(...values)
    .run()
  const after = await generation()
  expect(Number(after.split('-')[0])).toBeGreaterThan(
    Number(before.split('-')[0]),
  )
  expect(after.split('-')[1]).not.toBe(before.split('-')[1])
}

test('Given pre-migration cards and old writers, when public metadata, visibility, profile pictures or citations change, then their generation changes in the same database', async () => {
  await changed(
    "UPDATE deployments SET title='Renamed', cover_path='cover.png' WHERE id=?",
    current,
  )
  await changed("UPDATE decks SET slug='renamed' WHERE id='first'")
  await changed(
    "UPDATE accounts SET handle='renamed-author' WHERE user_id=?",
    OWNER_ID,
  )
  await changed(
    "INSERT INTO profiles(user_id, name) VALUES (?, 'Author')",
    OWNER_ID,
  )
  await changed(
    "UPDATE profiles SET use_gravatar=0, name='New name' WHERE user_id=?",
    OWNER_ID,
  )
  await changed(
    'INSERT INTO profile_pictures(user_id,uploaded_at) VALUES (?, 20)',
    OWNER_ID,
  )
  await changed('DELETE FROM profile_pictures WHERE user_id=?', OWNER_ID)
  await changed(
    "INSERT INTO citations(deployment_id,target_handle,target_slug) VALUES (?, 'other','talk')",
    current,
  )
  await changed('DELETE FROM citations WHERE deployment_id=?', current)
  await changed("UPDATE decks SET hidden_at=10 WHERE id='first'")
  await changed("UPDATE decks SET hidden_at=NULL WHERE id='first'")
  await changed(
    "INSERT INTO suspensions(user_id,reason,suspended_at,suspended_by) VALUES (?, 'reason', 1,'operator@example.com')",
    OWNER_ID,
  )
  await changed('DELETE FROM suspensions WHERE user_id=?', OWNER_ID)
})

test('Given private drafts and a public article, when autosave and publication are interleaved, then only changes that can affect the anonymous cards require a new key', async () => {
  const before = await generation()
  await seedDeck(db, 'private')
  const draft = await seedDeployment(db, 'private')
  await db
    .prepare(
      "INSERT INTO citations(deployment_id,target_handle,target_slug) VALUES (?, 'other','talk')",
    )
    .bind(draft)
    .run()
  await db
    .prepare(
      "INSERT INTO articles(deck_id,body,status,created_at,updated_at) VALUES ('first','draft','draft',1,1)",
    )
    .run()
  await db
    .prepare(
      "UPDATE articles SET draft_body='unsaved public version', revision=revision+1 WHERE deck_id='first'",
    )
    .run()
  expect(await generation()).toBe(before)
  await changed("UPDATE articles SET status='published' WHERE deck_id='first'")
  await changed(
    "INSERT INTO article_citations(deck_id,target_handle,target_slug) VALUES ('first','other','article')",
  )
  await changed("DELETE FROM article_citations WHERE deck_id='first'")
  await changed("UPDATE articles SET status='draft' WHERE deck_id='first'")
})

test('F44-AC48: Given two slides a community listed at a gathering, when one is edited, then the generation changes with its title or its address, and with nothing else', async () => {
  const meetingUrl = 'https://editors.example/a'
  await seedCommunity(db, {
    id: 6,
    handle: 'editors',
    links: ['https://editors.example/'],
  })
  const list = (n: number) =>
    addExternalTalk(db, {
      communityId: 6,
      meetingUrl,
      title: 'One',
      presenter: '',
      url: `https://s.example/${n}`,
      playerUrl: null,
      addedBy: OWNER_ID,
      now: 1,
    })
  await list(1)
  const added = await list(2)
  const target = {
    communityId: 6,
    talkId: added.kind === 'added' ? added.id : 0,
    userId: OWNER_ID,
  }
  const edit = (title: string, presenterPostUrl?: string, userId = OWNER_ID) =>
    updateMeetingTalk(db, { ...target, userId }, meetingUrl, {
      title,
      presenterPostUrl,
    })
  /** With the address the form was opened at, and the one it was sent with. */
  const correct = (from: number, to: number, title: string, presenter = '') =>
    updateExternalTalk(
      db,
      { ...target, pageUrl: meetingUrl, url: `https://s.example/${from}` },
      { title, presenter, url: `https://s.example/${to}` },
      null,
    )
  const steps: readonly [() => Promise<unknown>, unknown, boolean][] = [
    [() => edit('Two'), true, true],
    [() => edit('Two'), true, false],
    [() => edit('Two', 'https://x.com/a/status/1'), true, false],
    [() => edit('Not theirs', undefined, '9'), false, false],
    [() => correct(2, 3, 'Two'), 'updated', true],
    [() => correct(3, 3, 'Three'), 'updated', true],
    [() => correct(3, 3, 'Three', 'Someone'), 'updated', false],
    [() => correct(3, 1, 'Listed'), 'duplicate', false],
    [() => correct(2, 4, 'Gone'), 'stale', false],
    [() => correct(2, 2, 'Gone'), 'stale', false],
  ]
  for (const [n, [step, answer, moves]] of steps.entries()) {
    const before = await generation()
    expect(await step(), `step ${n}`).toBe(answer)
    expect((await generation()) !== before, `step ${n}`).toBe(moves)
  }
  expect(
    await db
      .prepare(
        'SELECT url, normalized_url, title, presenter, presenter_post_url FROM external_talks WHERE id=?',
      )
      .bind(target.talkId)
      .first(),
  ).toEqual({
    url: 'https://s.example/3',
    normalized_url: 'https://s.example/3',
    title: 'Three',
    presenter: 'Someone',
    presenter_post_url: 'https://x.com/a/status/1',
  })
})

test('F44-AC48: Given gatherings, when a link, an event, a listed slide, an address of a community or a slide registered on another site changes what the posters show, then the generation changes, and not when a cover is looked up again or a registration is still a draft', async () => {
  await seedCommunity(db, {
    id: 7,
    handle: 'group',
    links: ['https://group.example/'],
  })
  const same = async (query: string, ...values: (string | number)[]) => {
    const before = await generation()
    await db
      .prepare(query)
      .bind(...values)
      .run()
    expect(await generation()).toBe(before)
  }
  const each: readonly string[] = [
    "INSERT INTO community_links(id,community_id,url,kind,host,created_at) VALUES (70,7,'https://meet.example/','web','meet.example',1)",
    "UPDATE community_links SET host='meet2.example' WHERE id=70",
    "INSERT INTO community_repo_links(community_id,url,created_at) VALUES (7,'https://github.com/a/b',1)",
    "UPDATE community_repo_links SET url='https://github.com/a/c'",
    'DELETE FROM community_repo_links',
    "INSERT INTO community_feed_events(link_id,event_key,added_at) VALUES (70,'https://luma.com/a',1)",
    'DELETE FROM community_feed_events',
    'DELETE FROM community_links WHERE id=70',
    "INSERT INTO luma_event_aliases(alias_key,event_key,added_at) VALUES ('https://luma.com/event/evt-a','https://luma.com/a',1)",
    "UPDATE luma_event_aliases SET event_key='https://luma.com/b'",
    'DELETE FROM luma_event_aliases',
    "INSERT INTO external_talks(id,community_id,gather_key,meeting_url,url,normalized_url,title,presenter,added_by,created_at) VALUES (90,7,'https://meet.example/a','https://meet.example/a','https://s.example/1','https://s.example/1','One','','1',1)",
    'UPDATE external_talks SET hidden_at=5 WHERE id=90',
    'DELETE FROM external_talks WHERE id=90',
  ]
  for (const query of each) await changed(query)

  await changed(
    "INSERT INTO related_links(id,deck_id,kind,url,title,position,created_at) VALUES ('l','first','other','https://meet.example/a','Tokyo',0,1)",
  )
  await db
    .prepare(
      "INSERT INTO events(id,key,service,ref,host,url,created_at) VALUES (80,'https://meet.example/a','web','a','meet.example','https://meet.example/a',1)",
    )
    .run()
  await changed(
    "INSERT INTO related_link_events(link_id,event_id,host,created_at) VALUES ('l',80,'meet.example',1)",
  )
  await changed("UPDATE events SET name='Tokyo #1' WHERE id=80")
  await changed("DELETE FROM related_link_events WHERE link_id='l'")
  await changed("UPDATE related_links SET title='Osaka' WHERE id='l'")
  await changed("DELETE FROM related_links WHERE id='l'")

  await db
    .prepare(
      "INSERT INTO external_talks(id,community_id,gather_key,meeting_url,url,normalized_url,title,presenter,added_by,created_at) VALUES (91,7,'k','https://meet.example/a','u','n','Two','','1',1)",
    )
    .run()
  await same(
    "UPDATE external_talks SET cover_source_url='u', cover_image_url='https://i.example/a.png', cover_expires_at=9 WHERE id=91",
  )

  // An author whose only public slide lies on another site.
  await db
    .prepare(
      "INSERT INTO accounts(user_id,handle,created_at) VALUES ('9','elsewhere',1)",
    )
    .run()
  await seedDeck(db, 'registered', '9')
  await same(
    "INSERT INTO external_slides(deck_id,source_url,normalized_url,title) VALUES ('registered','https://s.example/2','https://s.example/2','Draft')",
  )
  await same("UPDATE external_slides SET title='Still a draft'")
  await same("UPDATE decks SET slug='renamed-draft' WHERE id='registered'")
  await changed('UPDATE external_slides SET published_at=10')
  await changed("UPDATE external_slides SET title='Public'")
  // A new look for its cover brings the page's text again, the same as before.
  await saveSlideCover(
    db,
    'registered',
    'https://s.example/2',
    'https://i.example/b.png',
    20,
    null,
    { title: 'Public', description: null },
  )
  const looked = await generation()
  await saveSlideCover(
    db,
    'registered',
    'https://s.example/2',
    'https://i.example/c.png',
    30,
    await db
      .prepare('SELECT cover_expires_at FROM external_slides')
      .first<number>('cover_expires_at'),
    { title: 'Public', description: null },
  )
  expect(
    await db
      .prepare('SELECT cover_image_url FROM external_slides')
      .first('cover_image_url'),
  ).toBe('https://i.example/c.png')
  expect(await generation()).toBe(looked)
  await changed("UPDATE decks SET slug='renamed-public' WHERE id='registered'")
  await changed("UPDATE decks SET hidden_at=10 WHERE id='registered'")
  await changed("UPDATE accounts SET handle='moved' WHERE user_id='9'")
  await changed(
    "INSERT INTO suspensions(user_id,reason,suspended_at,suspended_by) VALUES ('9','reason',1,'operator@example.com')",
  )
  await changed("DELETE FROM suspensions WHERE user_id='9'")
  await changed('DELETE FROM external_slides')
})

test('F44-AC46: Given the newest people and communities, when someone without a slide or a community comes, changes how they are shown or goes, then the generation changes, and not when only the time of a look at Gravatar does', async () => {
  // Someone with a public slide moves it once, as before.
  const known = await generation()
  await changed(
    "INSERT INTO profiles(user_id,name) VALUES (?, 'Known') ON CONFLICT(user_id) DO UPDATE SET name='Known too'",
    OWNER_ID,
  )
  expect(Number.parseInt(await generation())).toBe(Number.parseInt(known) + 1)
  for (const query of [
    "INSERT INTO accounts(user_id,handle,created_at) VALUES ('20','newcomer',1)",
    "UPDATE accounts SET handle='renamed' WHERE user_id='20'",
    "INSERT INTO profiles(user_id,name) VALUES ('20','Someone')",
    "UPDATE profiles SET name='Someone else' WHERE user_id='20'",
    "UPDATE profiles SET gravatar_at=7, gravatar_found=0 WHERE user_id='20'",
    "UPDATE profiles SET gravatar_at=8, gravatar_found=1 WHERE user_id='20'",
    "INSERT INTO profile_pictures(user_id,uploaded_at) VALUES ('20',1)",
    "UPDATE profile_pictures SET uploaded_at=2 WHERE user_id='20'",
    "DELETE FROM profile_pictures WHERE user_id='20'",
    "INSERT INTO suspensions(user_id,reason,suspended_at,suspended_by) VALUES ('20','reason',1,'operator@example.com')",
    "DELETE FROM suspensions WHERE user_id='20'",
    "INSERT INTO communities(id,name,color,created_at) VALUES (8,'New','red',1)",
    "INSERT INTO handles(handle,owner_kind,owner_id,created_at) VALUES ('new-group','community','8',1)",
    "UPDATE communities SET name='Renamed' WHERE id=8",
    "UPDATE handles SET handle='newer-group' WHERE owner_id='8'",
    "DELETE FROM handles WHERE owner_id='8'",
    'DELETE FROM communities WHERE id=8',
  ])
    await changed(query)
  const before = await generation()
  for (const query of [
    "UPDATE profiles SET gravatar_at=9, bio='Hello' WHERE user_id='20'",
    "UPDATE profiles SET name=name WHERE user_id='20'",
  ])
    await db.prepare(query).run()
  expect(await generation()).toBe(before)
  await changed("DELETE FROM profiles WHERE user_id='20'")
  await changed("DELETE FROM accounts WHERE user_id='20'")
})

test('Given two simultaneous publications, when one is taken down or a later transaction rolls back, then readers see a matching committed generation', async () => {
  const before = await generation()
  const ids = await Promise.all([
    seedPublic(db, 'parallel-one', 2, 'One'),
    seedPublic(db, 'parallel-two', 3, 'Two'),
  ])
  const published = await generation()
  expect(Number(published.split('-')[0]) - Number(before.split('-')[0])).toBe(2)
  await expect(
    db.batch([
      db.prepare(
        "UPDATE decks SET public_deployment_id = NULL WHERE id = 'parallel-one'",
      ),
      db
        .prepare(
          'INSERT INTO public_home_generation(id,sequence,token) VALUES (2,0,?)',
        )
        .bind('a'.repeat(32)),
    ]),
  ).rejects.toThrow()
  expect(await generation()).toBe(published)
  expect(
    await db
      .prepare("SELECT public_deployment_id FROM decks WHERE id='parallel-one'")
      .first('public_deployment_id'),
  ).toBe(ids[0])
  await changed(
    "UPDATE decks SET public_deployment_id=NULL WHERE id='parallel-one'",
  )
  await changed(
    "UPDATE decks SET public_deployment_id=? WHERE id='parallel-one'",
    ids[0]!,
  )
  await changed(
    "UPDATE decks SET deleted_at=5,public_deployment_id=NULL WHERE id='parallel-two'",
  )
})

test('Given a public card, when an old writer hides the author then releases them, then the same listing read and its generation change together', async () => {
  const author = 'test-generation-reader'
  await db
    .prepare('INSERT INTO accounts(user_id,handle,created_at) VALUES (?,?,1)')
    .bind(author, 'display-author')
    .run()
  await seedPublic(db, 'generation-visible', 25, 'Visible', author)
  const visible = async () =>
    (await listNewSlides(db, { viewer: null, limit: 2, after: null })).some(
      (card) => card.slug === 'generation-visible',
    )
  expect(await visible()).toBe(true)
  const before = await generation()
  await db
    .prepare(
      'INSERT INTO mutes(muter_user_id, muted_user_id, created_at) VALUES (?,?,1)',
    )
    .bind(OWNER_ID, author)
    .run()
  expect(await generation()).toBe(before)
  await changed(
    "INSERT INTO suspensions(user_id,reason,suspended_at,suspended_by) VALUES (?, 'stop', 1, 'operator@example.com')",
    author,
  )
  expect(await visible()).toBe(false)
  await changed('DELETE FROM suspensions WHERE user_id=?', author)
  expect(await visible()).toBe(true)
})

test('Given an invalid generation row, when it is read, then it supplies no shared HTML key', async () => {
  const row = await db
    .prepare('SELECT sequence,token FROM public_home_generation WHERE id=1')
    .first<{ sequence: number; token: string }>()
  try {
    await db
      .prepare('UPDATE public_home_generation SET token=? WHERE id=1')
      .bind('z'.repeat(32))
      .run()
    expect(await readHomeGeneration(db)).toBeNull()
    await db.prepare('DELETE FROM public_home_generation WHERE id=1').run()
    expect(await readHomeGeneration(db)).toBeNull()
  } finally {
    await db
      .prepare(
        'INSERT OR REPLACE INTO public_home_generation(id,sequence,token) VALUES (1,?,?)',
      )
      .bind(row!.sequence, row!.token)
      .run()
  }
})

test('F50-AC300: Given a public slide, When its cover is kept in another language, Then the generation moves, and not for a page of an article, nor once the slide is withdrawn', async () => {
  const id = await seedPublic(db, 'covered', 40, '表紙')
  const moved = async (work: () => Promise<unknown>) => {
    const before = await generation()
    await work()
    return (await generation()) !== before
  }
  const cover = () => keepCover(platform.env, 'covered', id, 'en')
  expect(await moved(cover)).toBe(true)
  const target = { kind: 'page', deploymentId: id, page: 2 } as const
  const key = await translatedImageShotKey(target, 'en')
  const page = { target, key, deckId: 'covered' as DeckId }
  const taken = { kind: 'shot', bytes: new Uint8Array(1) } as const
  expect(await moved(() => keepShot(platform.env, page, taken, 1))).toBe(false)
  await db
    .prepare("UPDATE decks SET public_deployment_id=NULL WHERE id='covered'")
    .run()
  expect(await moved(cover)).toBe(false)
})
