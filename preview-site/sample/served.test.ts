import { afterAll, beforeAll, expect, test } from 'vitest'
import { readCitedBy, readCites } from '../../src/citations/store'
import type { DeckSlug } from '../../src/decks/deck-id'
import { listDeckEvents } from '../../src/events/store'
import { readViewerTalks } from '../../src/share/viewer-talks-store'
import { getPlatformProxy } from '../../src/test-platform'
import { buildSample } from './build'
import { EVENTS } from './gatherings'
import { SLIDES } from './slides'

const platform = await getPlatformProxy<Env>({ persist: false })
const db = platform.env.DB

beforeAll(async () => {
  const { statements } = buildSample('https://preview.slide.example')
  await db.batch(
    ['PRAGMA defer_foreign_keys = on', ...statements].map((statement) =>
      db.prepare(statement),
    ),
  )
})
afterAll(() => platform.dispose())

const deckOf = async (slug: string) =>
  (await db
    .prepare(
      'SELECT id AS deckId, public_deployment_id AS deploymentId FROM decks WHERE slug = ?',
    )
    .bind(slug)
    .first<{ deckId: string; deploymentId: string }>())!

const eventsOf = async (slug: string) =>
  listDeckEvents(db, (await deckOf(slug)).deckId)

const slugs = (decks: readonly Readonly<{ slug: string }>[]) =>
  decks.map(({ slug }) => slug)

test('PRV-AC8: Given a slide that was shown at gatherings, When the service reads them, Then it finds each in order, with its community', async () => {
  for (const { slug, events = [] } of SLIDES)
    expect(
      (await eventsOf(slug)).map(({ firstTitle }) => firstTitle),
      slug,
    ).toEqual(events.map((name) => EVENTS[name].name))
  expect(
    (await eventsOf('keyboard')).map(({ community }) => community?.name),
  ).toEqual(['しもきた LT ナイト', 'よなよな電子工作'])
})

test('PRV-AC8: Given a slide that was shown at a gathering, When the service looks for other talks, Then it finds those of that evening and of the evenings before', async () => {
  const { deckId } = await deckOf('first-talk')
  const talks = await readViewerTalks(db, {
    deckId,
    events: await eventsOf('first-talk'),
    viewer: null,
  })
  expect(slugs(talks!.sameEvent)).toEqual([
    'needle',
    'colour-space',
    'cat-collar',
    'crossing',
    'keyboard',
  ])
  expect(slugs(talks!.otherEvents)).toEqual(['haiku-regex', 'one-bit', 'radio'])
})

test('PRV-AC8: Given slides and articles that link to others, When the service reads what each quotes, Then it is what they link to', async () => {
  const quotes: Record<string, string[]> = {
    // The one its article shows, and the one its last page names.
    'first-talk': ['needle', 'meetup-notes'],
    needle: ['one-bit'],
    'one-bit': ['colour-space'],
    quoting: ['first-talk'],
  }
  for (const { slug, hours } of SLIDES)
    if (hours !== null)
      expect(
        slugs(await readCites(db, await deckOf(slug), null)),
        slug,
      ).toEqual(quotes[slug] ?? [])
  const cited = await readCitedBy(db, 'yuzu', 'first-talk' as DeckSlug, 3, null)
  expect(slugs(cited.decks)).toEqual(['quoting'])
})
