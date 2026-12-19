/**
 * Tests taken out of the CI runs that block a merge because they fail on
 * `main` from time to time. CI still runs each one on its engine in a step
 * that only warns, so a fix can be seen before the entry is removed. The
 * flaky-watch sweep keeps the listed issues open.
 *
 * Add an entry only for a test that failed on `main` at least twice and has
 * an open issue about the flake. Remove the entry in the pull request that
 * fixes the flake. `test` is the test's own title, exactly as written.
 * See docs/dev/architecture.md (揺れたテストを隔離する).
 */
export const QUARANTINE = [
  {
    file: 'src/preview/real-tools.browser.test.ts',
    test: "F49-AC37 F49-AC38 F49-AC39: Given the real output of Slidev, which a frame script counts pages of, When the reader opens vertical reading on a phone, Then it stacks one frame per page up to the last page and no frame beyond it, and the viewer's own page navigation is unchanged",
    engines: ['chromium'],
    issue: 1500,
  },
  {
    file: 'src/share/viewer.browser.test.ts',
    test: 'F49-AC59: Given a phone viewer, When the reader opens vertical reading, switches to fullscreen and goes back, Then each page frame loads its page once and the viewer comes back',
    engines: ['webkit'],
    issue: 1340,
  },
  {
    file: 'src/preview/page-script.browser.test.ts',
    test: 'F49-AC38: Given slides of Slidev whose first page holds a decoy "1 / 100", When the viewer tells the frame vertical reading, Then the total is the one of the controls label',
    engines: ['webkit'],
    issue: 1435,
  },
]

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
