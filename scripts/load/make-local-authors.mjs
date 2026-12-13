#!/usr/bin/env node
// Writes signed-in authors into a local Worker's D1 and prints their cookies
// as a JSON list, the file the upload script reads with --cookies.
// The state directory selects the local D1 database.
//
//   node scripts/load/make-local-authors.mjs STATE_DIRECTORY COUNT > cookies.json
//
// BETTER_AUTH_SECRET names the Worker's secret; the default is the one
// .agents/skills/verify-slide/launch.sh starts a Worker with.
import { randomUUID } from 'node:crypto'
import { executeLocalSql } from '../local-d1.mjs'
import { localAuthors } from './local-authors.mjs'

const [persistTo, countText] = process.argv.slice(2)
if (!persistTo || !countText)
  throw new Error(
    'Usage: node scripts/load/make-local-authors.mjs STATE_DIRECTORY COUNT',
  )
const secret =
  process.env.BETTER_AUTH_SECRET ?? 'local-demo-only-better-auth-secret-000000'
const { sql, cookies } = localAuthors({
  count: Number(countText),
  secret,
  now: Date.now(),
  token: () => randomUUID().replaceAll('-', ''),
})
await executeLocalSql(sql, { persistTo })
console.log(JSON.stringify(cookies))
