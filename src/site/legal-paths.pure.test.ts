import { expect, it } from 'vitest'
import table from '../app/route-table.gen.ts?raw'
import { legalKinds, legalPath } from './legal-paths'

const fileRoutes = table.split('export const fileRoutes =')[1]
const earlyGets = Array.from(
  fileRoutes.matchAll(/method: 'GET',\s*path: '([^']+)',[^}]*early: e\d+\b/g),
  (match) => match[1],
)

it.each(legalKinds)('registers GET %s before the gates', (kind) => {
  expect(earlyGets).toContain(legalPath(kind))
})

it('keeps help, robots.txt and goodbye available during maintenance', () => {
  expect(earlyGets).toEqual(
    expect.arrayContaining([
      '/help',
      '/help/bot',
      '/help/:aim',
      '/help/:aim/:slug',
      '/robots.txt',
      '/goodbye',
    ]),
  )
})
