/**
 * What a pull request has to be checked for, from the paths it changes.
 * `.github/workflows/ci.yml` asks this in its `changes` job. A push to main
 * does not ask: it always runs everything, so what a pull request leaves out
 * is still checked there before a release.
 */

/** Documents that tests read, so a change to them counts as code. */
const TESTED_DOCUMENTS = ['docs/dev/er-diagram.md', 'docs/dev/deploy.md']

const DOCUMENT = /^(?:docs\/.*\.(?:md|canvas)|\.agents\/.*\.md|[^/]*\.md)$/

/**
 * What the tests on Firefox and WebKit look at: the viewer, the slides inside
 * it, reading offline, notes, links and translations on it, and the profile
 * picture shrunk in the browser. Parts and public files are taken whole, as
 * most of them reach the viewer. scripts/ci-scope.test.mjs checks that each
 * test file those jobs run is itself in here.
 */
const VIEWER = [
  /^components\//,
  /^public\//,
  /^src\/(?:app|covers|links|offline|pages|preview|share|sticky-notes|translations)\//,
  /^src\/communities\/external-/,
  // The article under the slides, and the pictures of pages in it.
  /^src\/articles\/(?:viewer-article|article-page-navigation-client)\./,
  /^src\/profile\/(?:fixtures\/|(?:test-)?picture)/,
  // The last of these answers what no other route does: /@handle/slug.
  /^src\/routes\/(?:(?:@content|_offline|covers|link|view)\/|\[\.\.\.rest\])/,
  /^src\/routes\/api\/(?:public\/translations|sticky-notes|viewer-lists)\//,
  // Helpers of the browser tests, such as src/test-open-browser.ts.
  /^src\/test-[^/]*$/,
  // What the jobs run and build with: configs, dependencies, the workflow.
  /^[^/]*\.(?:json|jsonc|yaml|ts)$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/(?:ci-scope|prefer-fast-mirror|quarantine)[^/]*$/,
]

const isCode = (path) => TESTED_DOCUMENTS.includes(path) || !DOCUMENT.test(path)

/**
 * `code`: the tests, the build and the complexity check are needed.
 * `viewer`: so are the viewer's tests on Firefox and WebKit.
 *
 * @param {string[]} paths Changed paths; a renamed file lists both of its own.
 */
export function ciScope(paths) {
  if (!paths.length) throw new RangeError('no changed path was given')
  return {
    code: paths.some(isCode),
    viewer: paths.some((path) => VIEWER.some((rule) => rule.test(path))),
  }
}
