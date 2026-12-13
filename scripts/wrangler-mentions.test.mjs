import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { mentionsWrangler, unexpectedMentions } from './wrangler-mentions.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))

/**
 * Files mentioning wrangler when this check was added. The list only shrinks.
 * When a file stops mentioning the word, delete its entry. Do not add a file.
 * The only exception is stage 2 of the removal (docs/dev/cloudflare-cli.md):
 * cloudflare.config.ts, src/cloudflare-config.test.ts and
 * src/worker-config-compare*.ts, which compare the two forms of the settings
 * and go with wrangler.jsonc at stage 10.
 */
const KNOWN = [
  '.agents/skills/dev-loop/SKILL.md',
  '.agents/skills/verify-slide/SKILL.md',
  '.agents/skills/verify-slide/features/README.md',
  '.agents/skills/verify-slide/launch.sh',
  '.dev.vars.example',
  '.gitignore',
  'CHANGELOG.md',
  'cloudflare.config.ts',
  'docs/dev/abuse-response.md',
  'docs/dev/alerts-runbook.md',
  'docs/dev/alerts.md',
  'docs/dev/architecture.md',
  'docs/dev/backup.md',
  'docs/dev/cloudflare-cli.md',
  'docs/dev/deploy.md',
  'docs/dev/design.md',
  'docs/dev/development.md',
  'docs/dev/f01-local-slice.md',
  'docs/dev/f02-publication.md',
  'docs/dev/f03-sharing.md',
  'docs/dev/f17-takedown.md',
  'docs/dev/f20-notifications.md',
  'docs/dev/f22-browser-drop.md',
  'docs/dev/f23-agent-upload.md',
  'docs/dev/f28-email-login.md',
  'docs/dev/f33-luma-feeds.md',
  'docs/dev/f35-agent-export.md',
  'docs/dev/f36-help-frame.md',
  'docs/dev/f42-open-signup.md',
  'docs/dev/f43-email-handling.md',
  'docs/dev/f45-link-gathering.md',
  'docs/dev/f50-auto-translation.md',
  'docs/dev/frontend-migration.md',
  'docs/dev/index.md',
  'docs/dev/maintenance.md',
  'docs/dev/metrics-setup.md',
  'docs/dev/metrics.md',
  'docs/dev/outbound-requests.md',
  'docs/dev/release-flow.md',
  'docs/dev/scale-cost.md',
  'docs/dev/scope3-integration.md',
  'docs/dev/scope4-integration.md',
  'docs/dev/scope4-verification.md',
  'docs/dev/service-basics.md',
  'docs/features/f05-page-ogp.md',
  'docs/features/f22-browser-drop.md',
  'docs/features/f28-email-login.md',
  'docs/features/f38-maintenance-notice.md',
  'docs/features/f42-open-signup.md',
  'docs/features/f43-email-handling.md',
  'package.json',
  'scripts/db-export-plan.mjs',
  'scripts/db-export-plan.pure.test.mjs',
  'scripts/db-export-without-email.mjs',
  'scripts/db-export-without-email.test.mjs',
  'scripts/demo-citations.mjs',
  'scripts/demo-scope4.mjs',
  'scripts/load/make-local-authors.mjs',
  'scripts/owner-cookie.test.mjs',
  'scripts/post-deploy-check.mjs',
  'scripts/pure-test-dependencies.mjs',
  'scripts/pure-test-dependencies.pure.test.mjs',
  'scripts/release-deploy.mjs',
  'scripts/release-deploy.test.mjs',
  'scripts/release-flow.test.mjs',
  'scripts/release-options.mjs',
  'scripts/release-options.pure.test.mjs',
  'scripts/release-steps.mjs',
  'scripts/release-steps.pure.test.mjs',
  'scripts/service-assets.test.mjs',
  'scripts/verify-upload.mjs',
  'scripts/wrangler-mentions.mjs',
  'scripts/wrangler-mentions.pure.test.mjs',
  'scripts/wrangler-mentions.test.mjs',
  'src/alerts/runbook.test.ts',
  'src/app/cron-events.test.ts',
  'src/app/cron-task.ts',
  'src/auth/signup-mode.ts',
  'src/backups/test-buckets.ts',
  'src/backups/test-wrangler.jsonc',
  'src/cloudflare-config.test.ts',
  'src/covers/page-routes.test.ts',
  'src/covers/shot.ts',
  'src/env-optional.pure.test.ts',
  'src/env.d.ts',
  'src/feeds/mock-config.test.ts',
  'src/mail/outbox-store.test.ts',
  'src/metrics/day-query.ts',
  'src/operator/wrangler-config.test.ts',
  'src/service-assets/routes.test.ts',
  'src/share/viewer.test.ts',
  'src/site/reader-rate-limit.test.ts',
  'src/site/static-assets.test.ts',
  'src/test-platform.ts',
  'src/test-worker-config.ts',
  'src/worker-config-compare.pure.test.ts',
  'src/worker-config-compare.ts',
  'src/worker-config.ts',
  'tsconfig.json',
  'watcher/src/independence.test.ts',
  'watcher/wrangler.check.jsonc',
  'watcher/wrangler.jsonc',
  'worker-configuration.d.ts',
  'wrangler.assets.jsonc',
  'wrangler.jsonc',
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
