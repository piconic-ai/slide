/**
 * Tests taken out of the CI runs that block a merge because they fail on
 * `main` from time to time. CI still runs each one on its engine in a step
 * that only warns, so a fix can be seen before the entry is removed. The
 * flaky-watch sweep keeps the listed issues open.
 *
 * Add an entry only for a test that failed on `main` at least twice and has
 * an open issue about the flake; a single failure is investigated as before.
 * Entries are added by hand, never automatically: a real bug can show up as a
 * flake. Remove the entry in the pull request that fixes the flake, and close
 * the issue there too (a failure in the warn-only step is not recorded by
 * flaky-watch, so the issue stays open until then). `test` is the test's own title, exactly as written.
 * See docs/dev/architecture.md (揺れたテストを隔離する).
 */
export const QUARANTINE = []

export const ENGINES = ['chromium', 'webkit', 'firefox']

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * One alternative per quarantined title of an engine. Vitest (4.1) matches a
 * name pattern against the describe titles and the test title joined by
 * spaces, without the file path, so each alternative allows describe titles
 * before the exact title. scripts/quarantine.test.mjs checks that no other
 * test in the test tree has the same title or ends with it.
 */
function alternatives(entries, engine) {
  return [
    ...new Set(
      entries
        .filter((e) => e.engines.includes(engine))
        .map((e) => `(?:.* )?${escape(e.test)}`),
    ),
  ]
}

/**
 * A Vitest name pattern that leaves out the quarantined tests of an engine,
 * or '' when none is quarantined there.
 */
export function excludePattern(entries, engine) {
  const list = alternatives(entries, engine)
  return list.length ? `^(?!(?:${list.join('|')})$)` : ''
}

/** A Vitest name pattern that keeps only the quarantined tests of an engine. */
export function includePattern(entries, engine) {
  const list = alternatives(entries, engine)
  return list.length ? `^(?:${list.join('|')})$` : ''
}

/** The test files that hold the quarantined tests of an engine. */
export function quarantinedFiles(entries, engine) {
  return [
    ...new Set(
      entries.filter((e) => e.engines.includes(engine)).map((e) => e.file),
    ),
  ].sort()
}

/** The issues of quarantined tests, which must stay open while listed. */
export function quarantinedIssues(entries) {
  return new Set(entries.map((e) => e.issue))
}
