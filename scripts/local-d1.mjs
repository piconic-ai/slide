// For local state only. With --local, the SQL never reaches Cloudflare.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  databaseIdOf,
  rawArguments,
  runChunks,
  stateDirectoryOf,
} from './local-d1-plan.mjs'
import { chunkSql } from './sql-chunks.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))

export async function executeLocalSql(sql, { persistTo } = {}) {
  const stateDirectory = stateDirectoryOf(
    persistTo,
    process.env.SLIDE_PERSIST_TO,
  )
  const { default: config } = await import('../cloudflare.config.ts')
  const databaseId = databaseIdOf(
    await config({ mode: 'production', command: 'build' }),
  )
  runChunks(chunkSql(sql), (chunk) => {
    const args = rawArguments({ databaseId, persistTo: stateDirectory, chunk })
    try {
      execFileSync('node_modules/.bin/cf', args, { cwd: root, stdio: 'pipe' })
    } catch (cause) {
      throw new Error(
        cause.stderr?.toString().trim() ||
          `cf d1 raw exited with status ${cause.status ?? 'unknown'}`,
        { cause },
      )
    }
  })
}
