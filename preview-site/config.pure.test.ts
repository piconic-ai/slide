import { expect, test } from 'vitest'
import type { ResolvedWorker } from '../src/worker-config'
import service, { application } from '../cloudflare.config'
// @ts-expect-error -- a plain ES module without type declarations
import { notApart as readApart } from './apart.mjs'
import settings from './cloudflare.config'

const notApart: (a: ResolvedWorker, b: ResolvedWorker) => string[] = readApart
const production = application.worker as unknown as ResolvedWorker
const preview = settings.worker as unknown as ResolvedWorker
const workerOf = (mode: string) =>
  (service as unknown as (context: unknown) => { worker: ResolvedWorker })({
    mode,
  }).worker

test('PRV-AC2: Given the settings of the preview site, When they are compared with production’s, Then nothing is shared', () => {
  expect(notApart(production, preview)).toEqual([])
  expect(preview.domains).toEqual(['preview.slide.community'])
  expect(preview.triggers).toEqual([
    {
      type: 'fetch',
      pattern: '*-preview.slideusercontent.com/*',
      zone: 'slideusercontent.com',
    },
  ])
})

const withEnv = (env: Record<string, unknown>) =>
  ({ ...preview, env: { ...preview.env, ...env } }) as ResolvedWorker

const spoiled: readonly (readonly [string, unknown])[] = [
  ...['DB', 'UPLOADS', 'ANALYTICS', 'AUTH_RATE_LIMITER', 'ACCESS_AUD'].map(
    (name) => [name, withEnv({ [name]: production.env[name] })] as const,
  ),
  ...['PUBLIC_ORIGIN', 'CONTENT_ORIGIN', 'TRANSLATION_AI_GATEWAY'].map(
    (name) => [name, withEnv({ [name]: production.env[name] })] as const,
  ),
  [
    'a store under production’s name',
    withEnv({ DB: { type: 'd1', name: 'slide', id: 'another' } }),
  ],
  [
    'the store of another Worker of production',
    withEnv({ UPLOADS: workerOf('service-assets').env.ARCHIVE }),
  ],
  [
    'a word that names a host of production',
    withEnv({
      NEW: { type: 'json', value: { to: 'https://slide.community' } },
    }),
  ],
  [
    'a kind of binding with no rule',
    withEnv({ JOBS: { type: 'queue', name: 'slide-preview-jobs' } }),
  ],
  [
    'no application of Access',
    withEnv({ ACCESS_AUD: { type: 'text', value: '' } }),
  ],
  ['production’s name', { ...preview, name: 'slide' }],
  ['production’s domain', { ...preview, domains: production.domains }],
  ['production’s routes', { ...preview, triggers: production.triggers }],
  [
    'a clock',
    { ...preview, triggers: [{ type: 'scheduled', schedule: '* * * * *' }] },
  ],
  ['a host of workers.dev', { ...preview, workersDev: true }],
  ['hosts of its versions', { ...preview, previewUrls: undefined }],
]

test.each(spoiled)(
  'PRV-AC2: Given the preview site had %s, When the settings are compared, Then that is told',
  (_, worker) => {
    expect(notApart(production, worker as ResolvedWorker)).not.toEqual([])
  },
)

test('PRV-AC2: Given the settings of production, When each of its modes is read, Then none is the preview site', () => {
  for (const mode of ['production', 'service-assets', 'preview'])
    expect(JSON.stringify(workerOf(mode))).not.toContain('slide-preview')
})
