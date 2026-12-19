import { spawnSync } from 'node:child_process'
import {
  ENGINES,
  QUARANTINE,
  excludePattern,
  includePattern,
  quarantinedFiles,
} from './quarantine.mjs'

/** Runs the quarantined tests of an engine and returns the exit status. */
function run(engine) {
  const files = quarantinedFiles(QUARANTINE, engine)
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
      includePattern(QUARANTINE, engine),
    ],
    { stdio: 'inherit', env },
  )
  return result.status ?? 1
}

const COMMANDS = {
  exclude: (engine) => process.stdout.write(excludePattern(QUARANTINE, engine)),
  run: (engine) => process.exit(run(engine)),
}

const [command, engine] = process.argv.slice(2)
if (!COMMANDS[command] || !ENGINES.includes(engine)) {
  console.error(
    `usage: node scripts/quarantine-run.mjs <${Object.keys(COMMANDS).join('|')}> <${ENGINES.join('|')}>`,
  )
  process.exit(2)
}
COMMANDS[command](engine)
