import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import config from '../cloudflare.config'
import { readWorkerConfig } from './test-worker-config'
import {
  canonicalFromCloudflare,
  canonicalFromWrangler,
} from './worker-config-compare'

// While wrangler.jsonc and wrangler.assets.jsonc still exist, the production
// settings are written twice. This keeps the two the same, setting by setting.
// `assets.directory` is not compared: in cloudflare.config.ts the directory is
// the Vite `publicDir`. wrangler.assets.jsonc names no account (the release
// takes it from the build), so the Worker for earlier assets is compared with
// the account of wrangler.jsonc: both Workers are in the same account.
const FORMS = [
  {
    mode: 'production',
    file: 'wrangler.jsonc',
    name: 'the application Worker',
  },
  {
    mode: 'service-assets',
    file: 'wrangler.assets.jsonc',
    name: 'the Worker for earlier assets',
  },
]

function wranglerSettings(file: string) {
  const settings = readWorkerConfig(file) as Record<string, unknown>
  const { account_id } = readWorkerConfig('wrangler.jsonc') as Record<
    string,
    unknown
  >
  return { account_id, ...settings }
}

async function resolved(mode: string) {
  return (await config({ mode, command: 'build' } as never)) as never
}

it.each(FORMS)(
  'CFC-AC3: Given $name in both forms, When its settings are compared, Then they are the same',
  async ({ mode, file }) => {
    const fromWrangler = canonicalFromWrangler(wranglerSettings(file))
    const fromCloudflare = canonicalFromCloudflare(await resolved(mode))
    expect(fromCloudflare).toEqual(fromWrangler)
  },
)

it.each(FORMS)(
  'CFC-AC3: Given $name, When each form is read, Then no setting is left unread by the comparison',
  async ({ mode, file }) => {
    const fromWrangler = canonicalFromWrangler(wranglerSettings(file))
    const fromCloudflare = canonicalFromCloudflare(await resolved(mode))
    expect({
      wrangler: fromWrangler.unhandled,
      cloudflare: fromCloudflare.unhandled,
    }).toEqual({ wrangler: [], cloudflare: [] })
  },
)

it('CFC-AC3: Given the application Worker, When its Access settings are read, Then the values are the ones the operator pages trust', async () => {
  const { worker } = (await resolved('production')) as {
    worker: { env: Record<string, { value?: string }> }
  }
  expect(worker.env.ACCESS_TEAM_DOMAIN?.value).toBe(
    'https://piconic-ai.cloudflareaccess.com',
  )
  expect(worker.env.OPERATOR_ORIGIN?.value).toBe(
    'https://admin.slide.community',
  )
  expect(worker.env.ACCESS_AUD?.value).toMatch(/^[0-9a-f]{64}$/)
})

// Production still deploys from the old files until the release moves to
// cloudflare.config.ts, so the promises about the production settings are kept
// for them as well: their tests above read the new form only. This file goes
// when the old files do.
it.each(FORMS)(
  'F43-AC12: Given the old file of $name, When it is read in full, Then MAIL_OUTBOX is nowhere in it, comments included, so production writes no box row',
  async ({ file }) => {
    expect(await readFile(file, 'utf8')).not.toContain('MAIL_OUTBOX')
    const config = readWorkerConfig(file) as {
      env?: Record<string, { vars?: Record<string, unknown> }>
    }
    for (const [environment, settings] of Object.entries(config.env ?? {}))
      expect(settings.vars ?? {}, environment).not.toHaveProperty('MAIL_OUTBOX')
  },
)

it.each(FORMS)(
  'REL-AC1: Given the old file of $name, When it is read, Then it adds no environment',
  ({ file }) => {
    expect(readWorkerConfig(file)).not.toHaveProperty('env')
  },
)
