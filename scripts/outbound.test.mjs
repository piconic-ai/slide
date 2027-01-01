import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { outboundUses } from './outbound.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Every source file that sends a request by itself, where it runs and where
 * the request may go. A Worker that requests an address someone else chose
 * can be pointed at what only the Worker can reach (SSRF), so such a file
 * goes through the guard in src/communities/external-oembed.ts. Adding a
 * file here is a decision: write down where its requests go and why that is
 * safe. See docs/dev/outbound-requests.md.
 */
const RECORDED = {
  // The Worker. Each request goes to a fixed host, or through the guard.
  'src/communities/external-oembed-client.ts': {
    runs: 'worker',
    to: 'Speaker Deck’s fixed oEmbed endpoint, or a public page an author or a community registered, what it advertises and the image it names as its cover, only through publicEmbedUrl and publicAddress (F44-AC52, F46-AC14, F46-AC30, F47-AC8, F47-AC60)',
    uses: ['fetch'],
  },
  'src/alerts/discord-client.ts': {
    runs: 'worker',
    to: 'discord.com (the alert webhook, D-58; no personal data in the body)',
    uses: ['fetch'],
  },
  'src/auth/turnstile-client.ts': {
    runs: 'worker',
    to: 'challenges.cloudflare.com (Turnstile)',
    uses: ['fetch'],
  },
  'src/feeds/luma-client.ts': {
    runs: 'worker',
    to: 'api.luma.com (Luma calendar feeds, D-60–D-69)',
    uses: ['fetch'],
  },
  'src/mail/mail-client.ts': {
    runs: 'worker',
    to: 'api.cloudflare.com (Email Sending)',
    uses: ['fetch'],
  },
  'src/metrics/analytics-client.ts': {
    runs: 'worker',
    to: 'api.cloudflare.com (Analytics Engine SQL API: reads the counts of the day, F40; the query holds no personal data)',
    uses: ['fetch'],
  },
  'src/operator/access-client.ts': {
    runs: 'worker',
    to: 'the certificates of the configured Cloudflare Access team',
    uses: ['remote-keys'],
  },
  'src/profile/gravatar-client.ts': {
    runs: 'worker',
    to: 'gravatar.com (second scope)',
    uses: ['fetch'],
  },
  'src/routes/avatars/[userId].get.ts': {
    runs: 'worker',
    to: 'gravatar.com, by handing the global fetch to gravatar-client',
    uses: ['fetch'],
  },
  'watcher/src/index.ts': {
    runs: 'worker',
    to: 'the watcher’s Discord webhook',
    uses: ['fetch'],
  },
  // The browser. Requests go to the service, from the person’s own page.
  'src/activity/activity-client.ts': {
    runs: 'browser',
    to: 'the same origin (markers and more days of the activity, F54)',
    uses: ['fetch'],
  },
  'src/articles/editor-session-client.ts': {
    runs: 'browser',
    to: 'the same origin (the article preview, F26)',
    uses: ['fetch'],
  },
  'src/drops/browser-client.ts': {
    runs: 'browser',
    to: 'the same origin (session and upload requests)',
    uses: ['fetch'],
  },
  'src/site/account-menu-client.ts': {
    runs: 'browser',
    to: 'the same origin (GET /api/session for the menu of the header, asked anew each time, F53-AC11)',
    uses: ['fetch'],
  },
  'src/site/more-posters-client.ts': {
    runs: 'browser',
    to: 'the same origin (GET /api/home/posters for the next posters of the top page, F44-AC39)',
    uses: ['fetch'],
  },
  'src/share/translated-image-client.ts': {
    runs: 'browser',
    to: 'the same origin (GET /covers/small/<width>/<ja|en>/<deploymentId>.webp for the covers of slides in lists, /covers/<ja|en>/<deploymentId>/<page>.jpg for pages in an article, then load the same image only on 200, F50-AC295, F50-AC319)',
    uses: ['fetch'],
  },
  'src/share/reading-launch-client.ts': {
    runs: 'browser',
    to: 'the same origin (one launch token per preview frame in vertical reading, F49-AC47)',
    uses: ['fetch'],
  },
  'src/share/list-title-translation-client.ts': {
    runs: 'browser',
    to: 'the same origin (POST /api/public/translations/titles for the cards of lists and the pages in articles that are near, F50)',
    uses: ['fetch'],
  },
  'src/share/viewer-relationship-client.ts': {
    runs: 'browser',
    to: 'the same origin (follow and mute from the viewer)',
    uses: ['fetch'],
  },
  'src/share/viewer-translation-stream-client.ts': {
    runs: 'browser',
    to: 'the same origin (POST /api/public/translations/:handle/:slug/stream with target and pages in the body, no source text in the URL, F50)',
    uses: ['fetch'],
  },
  'src/share/viewer-translation-source-client.ts': {
    runs: 'browser',
    to: 'the same origin (the translation of the page on screen and of the pages after it, F50)',
    uses: ['fetch'],
  },
  'src/site/router-client.ts': {
    runs: 'browser',
    to: 'the same origin (page navigation)',
    uses: ['fetch'],
  },
  'src/sticky-notes/delete-client.ts': {
    runs: 'browser',
    to: 'the same origin (deleting the reader’s own note, F48-AC91)',
    uses: ['fetch'],
  },
  'src/sticky-notes/mark-client.ts': {
    runs: 'browser',
    to: 'the same origin (the marker of the reader’s own note, F48-AC161)',
    uses: ['fetch'],
  },
  'src/site/noted-slides-client.ts': {
    runs: 'browser',
    to: 'the same origin (which slides the reader has notes on, F53-AC4)',
    uses: ['fetch'],
  },
  'src/sticky-notes/note-sheet-client.ts': {
    runs: 'browser',
    to: 'the same origin (a note that is stuck or edited, F48-AC108)',
    uses: ['fetch'],
  },
  'src/sticky-notes/viewer-notes-client.ts': {
    runs: 'browser',
    to: 'the same origin (the reader’s own notes on the slides, F48-AC112)',
    uses: ['fetch'],
  },
}

const SKIPPED = /\.test\.|\.d\.ts$|(^|\/)test-[^/]*$/
const CLIENT_COMPONENT = /^\s*['"]use client['"]/

function sourcesUnder(dir, keep) {
  return readdirSync(join(ROOT, dir), { recursive: true })
    .map((file) => `${dir}/${String(file).replaceAll('\\', '/')}`)
    .filter((path) => /\.tsx?$/.test(path) && !SKIPPED.test(path))
    .map((path) => [path, readFileSync(join(ROOT, path), 'utf8')])
    .filter(([path, source]) => keep(path, source))
}

describe('the source tree', () => {
  // Client components run in the reader's browser, not in the Worker.
  const sources = [
    ...sourcesUnder('src', () => true),
    ...sourcesUnder('watcher/src', () => true),
    ...sourcesUnder('preview-site', () => true),
    ...sourcesUnder(
      'components',
      (_, source) => !CLIENT_COMPONENT.test(source),
    ),
  ]
  const found = Object.fromEntries(
    sources
      .map(([path, source]) => [path, outboundUses(path, source)])
      .filter(([, uses]) => uses.length > 0),
  )

  it('D-02: Given the Worker and browser sources, when their own requests are read, then only the recorded files send any', () => {
    expect(found).toEqual(
      Object.fromEntries(
        Object.entries(RECORDED).map(([path, { uses }]) => [path, uses]),
      ),
    )
  })
})
