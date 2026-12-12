import { drizzle } from 'drizzle-orm/d1'
import { afterAll, expect, test } from 'vitest'
import { getPlatformProxy } from '../test-platform'
import { seedTalkLink } from '../communities/test-communities'
import { relatedLinks } from '../db/schema'
import { applyMigrations } from '../db/test-migrations'
import { seedDeck } from '../publication/test-support'

const platform = await getPlatformProxy<Env>({ persist: false })
const database = platform.env.DB
afterAll(() => platform.dispose())

test('F30-AC89: Given a link added to a deck, When its address names a repository in any spelling, Then repo_url is the one spelling, and NULL for any other address', async () => {
  await applyMigrations(database)
  await seedDeck(database, 'talk')
  const repo = 'https://github.com/owner/repo'
  for (const url of [
    'https://www.GitHub.com/Owner/Repo/?tab=readme-ov-file#x',
    'https://github.com/owner/repo/issues/1',
    'https://example.com/',
  ]) {
    await seedTalkLink(database, { deckId: 'talk', kind: 'other', url })
  }
  await seedTalkLink(database, { deckId: 'talk', kind: 'event', url: repo })
  const rows = await drizzle(database)
    .select({ repo: relatedLinks.repo_url })
    .from(relatedLinks)
    .orderBy(relatedLinks.position)
  expect(rows).toEqual([{ repo }, { repo: null }, { repo: null }, { repo }])
}, 60000)
