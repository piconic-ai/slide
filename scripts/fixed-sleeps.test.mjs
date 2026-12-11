import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { fixedSleeps } from './fixed-sleeps.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Fixed sleeps present when this check was added. The numbers only go down.
 * When a sleep is replaced with a wait for an observable result, lower the
 * count and delete the entry at zero. On a rename or split, move the entry
 * to the new file name(s). Keep or lower the total; never raise it.
 * Wait for the result instead (see docs/dev/architecture.md).
 */
const KNOWN = {
  'components/ProfilePictureField.test.tsx': 1,
  'components/ViewerFrameParts.test.tsx': 2,
  'scripts/upload-busy.test.mjs': 1,
  'src/communities/external-oembed-client.test.ts': 1,
  'src/embed/embed.browser.test.ts': 6,
  'src/exports/slide-export.test.ts': 3,
  'src/feeds/luma-client.test.ts': 1,
  'src/feeds/reader.test.ts': 1,
  'src/links/link-page.browser.test.ts': 1,
  'src/offline/version-offline.browser.test.ts': 4,
  'src/offline/viewer-offline.browser.test.ts': 1,
  'src/pages/gesture.browser.test.ts': 9,
  'src/preview/cross-deck.browser.test.ts': 5,
  'src/preview/page-script.browser.test.ts': 2,
  'src/preview/real-tools.browser.test.ts': 13,
  'src/share/end-card.browser.test.ts': 7,
  'src/share/link-check.browser.test.ts': 3,
  'src/share/viewer.browser.test.ts': 7,
  'src/site/home-timeline.browser.test.ts': 2,
  'src/site/rate-limit.test.ts': 1,
  'src/site/router.browser.test.ts': 3,
  'src/sticky-notes/list-look.browser.test.ts': 1,
  'src/uploads/api.test.ts': 2,
  'src/uploads/cleanup-store-race.test.ts': 1,
}

it('Given the test tree, when fixed sleeps are counted, then only the recorded counts are found', () => {
  const paths = ['src', 'components', 'scripts', 'watcher']
    .flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: true }).map(
        (file) => dir + '/' + file.replaceAll('\\', '/'),
      ),
    )
    .filter((path) =>
      /\.(?:test|spec)\.(?:[jt]sx?|[mc][jt]s)$|\/(?:test-[^/]*|[^/]*-test-support)\.ts$/.test(
        path,
      ),
    )
    .filter(
      (path) =>
        !path.startsWith('scripts/fixtures/') &&
        !path.includes('/node_modules/'),
    )
    // These examples intentionally contain sleeps.
    .filter((path) => path !== 'scripts/fixed-sleeps.pure.test.mjs')
    .sort()
  const found = Object.fromEntries(
    paths
      .map((path) => [
        path,
        fixedSleeps(readFileSync(join(ROOT, path), 'utf8'), path),
      ])
      .filter(([, count]) => count > 0),
  )
  expect(found).toEqual(KNOWN)
})
