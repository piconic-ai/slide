import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { testDeclarations } from './browser-tests.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Test declarations in each browser test file (`*.browser.test.*` and
 * `*.browser.spec.*`), as of
 * the commit that added this check. Browser tests are the slowest and most
 * often flaky layer, so they are written only for what a browser alone
 * decides (docs/dev/architecture.md, どの層で確かめるか).
 *
 * Keep this list equal to the tree. When tests move to a lower layer, lower
 * the count and delete the entry at zero. On a rename or split, move the
 * entry to the new file name(s). Raising a count or adding a file is allowed
 * only with a reason in the pull request body: which change the test must
 * catch, and why no lower layer can fail on that change.
 */
const KNOWN = {
  'scripts/preview.browser.test.ts': 1,
  'src/activity/activity.browser.test.ts': 2,
  'src/articles/article-frame-notice.browser.test.ts': 1,
  'src/articles/article-frame-stream.browser.test.ts': 4,
  'src/articles/article-frame-translation.browser.test.ts': 1,
  'src/articles/article-frame-window.browser.test.ts': 1,
  'src/articles/article-frames-scale.browser.test.ts': 1,
  'src/articles/article-frames.browser.test.ts': 1,
  'src/articles/article-image-language.browser.test.ts': 1,
  'src/articles/article-jump-translation.browser.test.ts': 1,
  'src/articles/article-long-paragraph.browser.test.ts': 1,
  'src/articles/article-long-translation.browser.test.ts': 1,
  'src/articles/article-translation.browser.test.ts': 11,
  'src/articles/article.browser.test.ts': 32,
  'src/articles/page-landing.browser.test.ts': 2,
  'src/articles/viewer.browser.test.ts': 3,
  'src/auth/login-layout.browser.test.ts': 1,
  'src/auth/signup-consent.browser.test.ts': 3,
  'src/backups/backup-frame.browser.test.ts': 1,
  'src/blocks/profile-menu.browser.test.ts': 1,
  'src/citations/list-title-translation.browser.test.ts': 1,
  'src/communities/community-images.browser.test.ts': 6,
  'src/communities/community.browser.test.ts': 10,
  'src/communities/external-viewer.browser.test.ts': 11,
  'src/communities/list-title-translation.browser.test.ts': 2,
  'src/covers/shot-frame.browser.test.ts': 6,
  'src/decks/colours.browser.test.ts': 1,
  'src/decks/edit-page.browser.test.ts': 3,
  'src/drops/drop.browser.test.ts': 32,
  'src/drops/stash.browser.test.ts': 20,
  'src/embed/embed.browser.test.ts': 9,
  'src/exports/export-download.browser.test.ts': 1,
  'src/help/help.browser.test.ts': 6,
  'src/links/gathering-page.browser.test.ts': 2,
  'src/links/link-page.browser.test.ts': 10,
  'src/links/list-title-translation.browser.test.ts': 2,
  'src/links/viewer-link-rows.browser.test.ts': 2,
  'src/maintenance/maintenance.browser.test.ts': 2,
  'src/mcp/settings-copy.browser.test.ts': 1,
  'src/metrics/page.browser.test.ts': 3,
  'src/notifications/preferences.browser.test.ts': 1,
  'src/offline/frame-support.browser.test.ts': 4,
  'src/offline/version-offline.browser.test.ts': 8,
  'src/offline/viewer-offline.browser.test.ts': 22,
  'src/operator/places.browser.test.ts': 3,
  'src/operator/takedowns.browser.test.ts': 1,
  'src/pages/gesture.browser.test.ts': 13,
  'src/preview/cross-deck.browser.test.ts': 10,
  'src/preview/page-script.browser.test.ts': 40,
  'src/preview/page-stream-ahead.browser.test.ts': 1,
  'src/preview/reading-flip.browser.test.ts': 1,
  'src/preview/reading.browser.test.ts': 1,
  'src/preview/real-tools-article.browser.test.ts': 3,
  'src/preview/real-tools-columns.browser.test.ts': 2,
  'src/preview/real-tools-reading.browser.test.ts': 6,
  'src/preview/real-tools-translation.browser.test.ts': 9,
  'src/preview/real-tools.browser.test.ts': 7,
  'src/profile/picture-auto.browser.test.ts': 17,
  'src/profile/profile-lists.browser.test.ts': 1,
  'src/profile/profile.browser.test.ts': 1,
  'src/profile/settings-form.browser.test.ts': 1,
  'src/reports/form.browser.test.ts': 1,
  'src/share/delete-viewer.browser.test.ts': 2,
  'src/share/image-language.browser.test.ts': 1,
  'src/share/link-check.browser.test.ts': 12,
  'src/share/list-title-translation.browser.test.ts': 3,
  'src/share/notes-beside.browser.test.ts': 7,
  'src/share/page-nav.browser.test.ts': 7,
  'src/share/reading-stream.browser.test.ts': 2,
  'src/share/reading-title-translation.browser.test.ts': 4,
  'src/share/reading-translation-choice.browser.test.ts': 3,
  'src/share/reading-translation-switch.browser.test.ts': 5,
  'src/share/reading-translation.browser.test.ts': 5,
  'src/share/translated-image-queue.browser.test.ts': 1,
  'src/share/translated-image.browser.test.ts': 1,
  'src/share/viewer-description-translation.browser.test.ts': 3,
  'src/share/viewer-layout.browser.test.ts': 19,
  'src/share/viewer-list-title-translation.browser.test.ts': 4,
  'src/share/viewer-text-only-original.browser.test.ts': 2,
  'src/share/viewer-text-only-resume.browser.test.ts': 1,
  'src/share/viewer-title-translation.browser.test.ts': 9,
  'src/share/viewer.browser.test.ts': 57,
  'src/site/account-link.browser.test.ts': 9,
  'src/site/account-picker.browser.test.tsx': 8,
  'src/site/fonts.browser.test.ts': 2,
  'src/site/footer-github.browser.test.ts': 4,
  'src/site/home-flip.browser.test.ts': 3,
  'src/site/home-list-title-translation.browser.test.ts': 2,
  'src/site/home-page.browser.test.ts': 10,
  'src/site/login-prompt.browser.test.ts': 12,
  'src/site/narrow.browser.test.ts': 29,
  'src/site/open-slide.browser.test.ts': 12,
  'src/site/router.browser.test.ts': 28,
  'src/site/style-src.browser.test.ts': 10,
  'src/sticky-notes/external-cover.browser.test.ts': 2,
  'src/sticky-notes/external.browser.test.ts': 1,
  'src/test-open-browser.browser.test.ts': 2,
  'src/translations/preference.browser.test.ts': 1,
}

it('Given the test tree, when browser test declarations are counted, then they match the recorded counts', () => {
  const paths = ['src', 'components', 'scripts', 'watcher']
    .flatMap((dir) =>
      readdirSync(join(ROOT, dir), { recursive: true }).map(
        (file) => dir + '/' + file.replaceAll('\\', '/'),
      ),
    )
    .filter((path) =>
      /\.browser\.(?:test|spec)\.(?:[jt]sx?|[mc][jt]s)$/.test(path),
    )
    .filter((path) => !path.includes('/node_modules/'))
    .sort()
  const found = Object.fromEntries(
    paths
      .map((path) => [
        path,
        testDeclarations(readFileSync(join(ROOT, path), 'utf8'), path),
      ])
      .filter(([, count]) => count > 0),
  )
  expect(found).toEqual(KNOWN)
})
