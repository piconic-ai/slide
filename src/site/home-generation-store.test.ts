import { afterAll, beforeAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { applyMigrations } from '../db/test-migrations'
import {
  OWNER_ID,
  seedDeck,
  seedDeployment,
  seedPublic,
} from '../publication/test-support'
import { listPublicDecks } from '../share/store'
import { readHomeGeneration } from './home-generation-store'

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
    (await listPublicDecks(db, { limit: 2 })).some(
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
