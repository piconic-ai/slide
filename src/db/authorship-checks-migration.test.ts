import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { seedDeck } from '../publication/test-support'
import { applyMigrations } from './test-migrations'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
afterAll(() => platform.dispose())

test('F47-AC55: Given disputes made under the operator-only flow, When 0086 is applied, Then the pending ones stay asked for and the decided ones are left alone', async () => {
  await applyMigrations(database, { until: '0085_document_query_free.sql' })
  await database
    .prepare(
      "INSERT INTO accounts (user_id, handle, created_at) VALUES ('c1','c1',1),('c2','c2',1)",
    )
    .run()
  await seedDeck(database, 'doc')
  await database
    .prepare(
      "INSERT INTO external_slides (deck_id, source_url, normalized_url, title) VALUES ('doc','https://a.example/x','https://a.example/x','x')",
    )
    .run()
  await database
    .prepare(
      `INSERT INTO authorship_disputes (id, deck_id, claimant_user_id, verification_code, created_at, status)
       VALUES ('pending','doc','c1','code-1',7,'pending'), ('rejected','doc','c2','code-2',8,'rejected')`,
    )
    .run()
  await applyMigrations(database, { after: '0085_document_query_free.sql' })
  const rows = await database
    .prepare(
      'SELECT id, status, requested_at, checked_at FROM authorship_disputes ORDER BY id',
    )
    .all()
  expect(rows.results).toEqual([
    { id: 'pending', status: 'pending', requested_at: 7, checked_at: null },
    {
      id: 'rejected',
      status: 'rejected',
      requested_at: null,
      checked_at: null,
    },
  ])
})
