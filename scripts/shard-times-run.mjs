import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { listedTimes, timesInLog } from './shard-times.mjs'

// Writes scripts/shard-times.json from the last successful CI runs of main.
// node scripts/shard-times-run.mjs [how many runs, 5 unless given]
const run = promisify(execFile)
const gh = async (...args) =>
  (await run('gh', args, { maxBuffer: 256 * 1024 * 1024 })).stdout

const limit = process.argv[2] ?? '5'
const ids = JSON.parse(
  await gh(
    'run',
    'list',
    '--workflow',
    'ci.yml',
    '--branch',
    'main',
    '--event',
    'push',
    '--status',
    'success',
    '--limit',
    limit,
    '--json',
    'databaseId',
  ),
).map((found) => String(found.databaseId))
const runs = await Promise.all(
  ids.map(async (id) => timesInLog(await gh('run', 'view', id, '--log'))),
)
const empty = ids.filter((_, index) => runs[index].size === 0)
if (!ids.length || empty.length)
  throw new Error(`No times of test files in the runs: ${empty.join(', ')}`)

const times = listedTimes(runs)
writeFileSync(
  new URL('./shard-times.json', import.meta.url),
  JSON.stringify(times, null, 2) + '\n',
)
console.log(
  `${Object.keys(times).length} files listed, from the runs ${ids.join(', ')}`,
)
