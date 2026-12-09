import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'

/** Every source file under src/, tests and test helpers left out. */
async function sources(dir = 'src'): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) return sources(path)
      return /\.tsx?$/u.test(entry.name) &&
        !/\.test\.tsx?$|test-[^/]*\.ts$|\.d\.ts$/u.test(entry.name)
        ? [path]
        : []
    }),
  )
  return nested.flat()
}

const withoutComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/(^|\s)\/\/ .*$/gmu, '')

// The global fetch called or passed on: `await fetch(`, `=> fetch(`,
// `= fetch`. A binding's or an entrypoint's own fetch (`env.ASSETS.fetch`,
// `override fetch(`) stays inside the Worker and is not one.
const GLOBAL_FETCH = /(?:\bawait|=>|=)\s*fetch\b/u

// The server-side destinations (D-02).
const OUTBOUND: Readonly<Record<string, string>> = {
  'src/alerts/discord-client.ts':
    'discord.com (the alert webhook, D-58; no personal data in the body)',
  'src/auth/turnstile-client.ts': 'challenges.cloudflare.com (Turnstile)',
  'src/communities/external-oembed-client.ts':
    'Speaker Deck’s fixed oEmbed endpoint or the public HTML slide and its advertised endpoint when a reader opens the viewer, or the public document URL an author registers to check its framing headers (F46-AC14, F46-AC30, F47-AC8)',
  'src/drops/browser-client.ts':
    'the same origin, from the author’s browser (session and upload requests)',
  'src/sticky-notes/end-card-client.ts':
    'the same origin, from the reader’s browser (the note on the end card, F48)',
  'src/sticky-notes/delete-client.ts':
    'the same origin, from the reader’s browser (deleting the reader’s own note, F48-AC69)',
  'src/sticky-notes/viewer-pages-client.ts':
    'the same origin, from the reader’s browser (the pages of the reader’s own notes, F48-AC63)',
  'src/feeds/luma-client.ts': 'api.luma.com (Luma calendar feeds, D-60–D-69)',
  'src/mail/mail-client.ts': 'api.cloudflare.com (Email Sending)',
  'src/metrics/analytics-client.ts':
    'api.cloudflare.com (Analytics Engine SQL API: reads the counts of the day, F40; it sends a query that holds no personal data)',
  'src/profile/gravatar-client.ts': 'gravatar.com (second scope)',
}

test('D-02: Given the source, When the global fetch is searched for, Then it is used only by the listed clients, the Luma client the one the third scope added', async () => {
  const found: string[] = []
  for (const path of await sources())
    if (GLOBAL_FETCH.test(withoutComments(await readFile(path, 'utf8'))))
      found.push(path)
  expect(found.sort()).toEqual(Object.keys(OUTBOUND).sort())
})
