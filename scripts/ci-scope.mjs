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
 * What runs the tests on Firefox and WebKit in a pull request. Any other
 * change is checked there by the push to main after the merge: of 187 runs of
 * pull requests in 2026-12, 3 failed on these engines alone. Left are what
 * the jobs run and build with, which a merge would otherwise try out on main,
 * and the pull request of a release, the only one to change CHANGELOG.md.
 */
const ENGINES = [
  /^CHANGELOG\.md$/,
  /^[^/.][^/]*\.(?:json|jsonc|yaml|ts)$/,
  /^\.github\/workflows\/ci\.yml$/,
  /^scripts\/(?:ci-scope|prefer-fast-mirror|quarantine)[^/]*$/,
  // Which engine a test opens, such as src/test-open-browser.ts.
  /^src\/test-[^/]*browser[^/]*$/,
]

const isCode = (path) => TESTED_DOCUMENTS.includes(path) || !DOCUMENT.test(path)

/**
 * `code`: the tests, the build and the complexity check are needed.
 * `engines`: so are the viewer's tests on Firefox and WebKit.
 *
 * @param {string[]} paths Changed paths; a renamed file lists both of its own.
 */
export function ciScope(paths) {
  if (!paths.length) throw new RangeError('no changed path was given')
  return {
    code: paths.some(isCode),
    engines: paths.some((path) => ENGINES.some((rule) => rule.test(path))),
  }
}
