import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { mentionsWrangler, unexpectedMentions } from './wrangler-mentions.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))

/**
 * Files mentioning wrangler. The list only shrinks. When a file stops
 * mentioning the word, delete its entry. Do not add a file.
 * What stays at the end (docs/dev/cloudflare-cli.md): CHANGELOG.md, the past
 * records of docs/dev/deploy.md, the names of the variables Workers Builds
 * sets (WRANGLER_CI_*) in the code that removes them and its tests, this check,
 * and the one place that says wrangler is not used. The rest goes with the
 * watcher Worker (stage 10b) and the rules (stage 10c).
 */
const KNOWN = [
  '.agents/skills/dev-loop/SKILL.md',
  'CHANGELOG.md',
  'docs/dev/alerts-runbook.md',
  'docs/dev/alerts.md',
  'docs/dev/cloudflare-cli.md',
  'docs/dev/deploy.md',
  'docs/dev/index.md',
  'docs/dev/maintenance.md',
  'docs/dev/release-flow.md',
  'docs/dev/scope4-integration.md',
  'scripts/release-deploy.test.mjs',
  'scripts/release-options.mjs',
  'scripts/release-options.pure.test.mjs',
  'scripts/wrangler-mentions.mjs',
  'scripts/wrangler-mentions.pure.test.mjs',
  'scripts/wrangler-mentions.test.mjs',
  'watcher/src/independence.test.ts',
  'watcher/wrangler.check.jsonc',
  'watcher/wrangler.jsonc',
]

it('CFC-AC2: Given the tracked files, When checked for wrangler mentions, Then only the recorded paths are found', () => {
  const tracked = execFileSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  const found = tracked.split('\0').filter((path) => {
    if (!path || path === 'pnpm-lock.yaml') return false
    const file = join(ROOT, path)
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false
    const bytes = readFileSync(file)
    return isUtf8(bytes) && mentionsWrangler(bytes.toString('utf8'))
  })
  expect(unexpectedMentions(found, KNOWN)).toEqual({ added: [], stale: [] })
})
