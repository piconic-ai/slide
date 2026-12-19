import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

/**
 * Tests taken out of the CI runs that block a merge because they fail on
 * `main` from time to time. CI still runs each one on its engine in a step
 * that only warns, so a fix can be seen before the entry is removed.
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

function titles(entries, engine) {
  return [
    ...new Set(
      entries.filter((e) => e.engines.includes(engine)).map((e) => e.test),
    ),
  ]
}

/**
 * A Vitest name pattern that leaves out the quarantined tests of an engine,
 * or '' when none is quarantined there. Vitest matches it against the full
 * name (describe titles, then the test title), so each title is anchored at
 * the end.
 */
export function excludePattern(entries, engine) {
  const list = titles(entries, engine)
  return list.length ? `^(?!.*(?:${list.map(escape).join('|')})$)` : ''
}

/** A Vitest name pattern that keeps only the quarantined tests of an engine. */
export function includePattern(entries, engine) {
  const list = titles(entries, engine)
  return list.length ? `(?:${list.map(escape).join('|')})$` : ''
}

/** The test files that hold the quarantined tests of an engine. */
export function quarantinedFiles(entries, engine) {
  return [
    ...new Set(
      entries.filter((e) => e.engines.includes(engine)).map((e) => e.file),
    ),
  ].sort()
}

/** Runs the quarantined tests of an engine and returns the exit status. */
function run(entries, engine) {
  const files = quarantinedFiles(entries, engine)
  if (!files.length) {
    console.log(`No test is quarantined on ${engine}.`)
    return 0
  }
  const env = { ...process.env }
  if (engine === 'chromium') delete env.BROWSER
  else env.BROWSER = engine
  const result = spawnSync(
    'pnpm',
    [
      'exec',
      'vitest',
      'run',
      ...files,
      '--testNamePattern',
      includePattern(entries, engine),
    ],
    { stdio: 'inherit', env },
  )
  return result.status ?? 1
}

const COMMANDS = {
  exclude: (entries, engine) =>
    process.stdout.write(excludePattern(entries, engine)),
  include: (entries, engine) =>
    process.stdout.write(includePattern(entries, engine)),
  files: (entries, engine) =>
    process.stdout.write(quarantinedFiles(entries, engine).join(' ')),
  run: (entries, engine) => process.exit(run(entries, engine)),
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [command, engine] = process.argv.slice(2)
  if (!COMMANDS[command] || !ENGINES.includes(engine)) {
    console.error(
      `usage: node scripts/quarantine.mjs <${Object.keys(COMMANDS).join('|')}> <${ENGINES.join('|')}>`,
    )
    process.exit(2)
  }
  COMMANDS[command](QUARANTINE, engine)
}
