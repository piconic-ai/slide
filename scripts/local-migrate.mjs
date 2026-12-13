// For local state only. With --local, migrations never reach Cloudflare.
// Usage: node scripts/local-migrate.mjs [state directory]
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  databaseIdOf,
  migrationsArguments,
  stateDirectoryOf,
} from './local-d1-plan.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const persistTo = stateDirectoryOf(
  process.argv[2],
  process.env.SLIDE_PERSIST_TO,
)
const { default: config } = await import('../cloudflare.config.ts')
const databaseId = databaseIdOf(
  await config({ mode: 'production', command: 'build' }),
)
execFileSync(
  'node_modules/.bin/cf',
  migrationsArguments({ databaseId, persistTo }),
  {
    cwd: root,
    stdio: 'inherit',
  },
)
