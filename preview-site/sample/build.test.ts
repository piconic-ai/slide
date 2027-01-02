import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { buildSample } from './build'
import { SLIDES } from './slides'

const ORIGIN = 'https://preview.slide.example'
const NOW = Date.UTC(2027, 0, 1, 12)
const HOUR = 3600

/** An empty database that the sample was put into, as one transaction. */
function filled(now = NOW) {
  const database = new DatabaseSync(':memory:')
  database.exec(
    `PRAGMA foreign_keys = ON; BEGIN; PRAGMA defer_foreign_keys = ON; ${buildSample(ORIGIN, now).statements.join(';\n')}; COMMIT`,
  )
  return database
}

const slidesOf = (database: DatabaseSync) =>
  database
    .prepare(
      'SELECT slug, decks.id AS deck, public_deployment_id AS version, first_published_at AS at FROM decks ORDER BY slug',
    )
    .all()
    .map((row) => ({ ...row })) as {
    slug: string
    deck: string
    version: string | null
    at: number | null
  }[]

test('PRV-AC8: Given the migrations of this checkout, When the sample is put into an empty database, Then every slide is there and no row names what is missing', () => {
  const database = filled()
  expect(database.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  const slides = slidesOf(database)
  expect(slides.map(({ slug }) => slug)).toEqual(
    SLIDES.map(({ slug }) => slug).toSorted(),
  )
  for (const { slug, version } of slides)
    expect(version === null, slug).toBe(
      SLIDES.find((slide) => slide.slug === slug)!.hours === null,
    )
  const keys = database
    .prepare('SELECT object_key FROM upload_files')
    .all()
    .map((row) => row.object_key)
  const files = buildSample(ORIGIN, NOW).files.map(({ key }) => key)
  for (const key of keys) expect(files).toContain(key)
  // What the service does on its own to a row goes on working.
  database.exec("UPDATE decks SET manual_title = 'x' WHERE slug = 'needle'")
  expect(
    database
      .prepare(
        "SELECT title FROM deployments JOIN decks ON decks.id = deck_id WHERE slug = 'needle'",
      )
      .get()?.title,
  ).toBe('x')
})

test('PRV-AC8: Given two builds a day apart, When their slides are compared, Then each is the same slide, as new to its build as to the other', () => {
  const day = 24 * HOUR
  const [first, second] = [filled(), filled(NOW + day * 1000)].map(slidesOf)
  expect(second).toEqual(
    first!.map((slide) => ({
      ...slide,
      at: slide.at === null ? null : slide.at + day,
    })),
  )
  const newest = Math.max(...first!.map(({ at }) => at ?? 0))
  expect(newest).toBe(NOW / 1000 - 3 * HOUR)
})

test('PRV-AC8: Given the sample, When its addresses are read, Then they lead to a page of the sample or to nowhere', () => {
  const { statements, files } = buildSample(ORIGIN, NOW)
  const text = [
    ...statements.filter((statement) => statement.startsWith('INSERT ')),
    ...files.map((file) => ('text' in file ? file.text : '')),
  ].join('\n')
  const hosts = Array.from(
    text.matchAll(/https?:\/\/([a-z0-9.-]+)|@([a-z0-9-]+\.[a-z.]+)/g),
    ([, site, mail]) => site ?? mail!,
  )
  // The names that are kept free of sites (RFC 2606).
  expect(hosts.filter((host) => !/(?:^|\.)example$/.test(host))).toEqual([])

  const named = text.split(`${ORIGIN}/`).slice(1)
  expect(named.length).toBeGreaterThan(4)
  for (const rest of named) {
    const [, handle, slug, page] =
      /^@([a-z]+)\/([a-z-]+)\/(\d+)/.exec(rest) ?? []
    const slide = SLIDES.find((one) => one.slug === slug && one.by === handle)
    expect(slide?.hours, rest.slice(0, 40)).toEqual(expect.any(Number))
    expect(Number(page)).toBeLessThanOrEqual(slide!.pages.length)
  }
})
