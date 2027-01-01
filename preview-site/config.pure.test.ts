import { expect, test } from 'vitest'
import { variablesOf, type ResolvedWorker } from '../src/worker-config'
import service, { application } from '../cloudflare.config'
import settings from './cloudflare.config'

const production = application.worker as unknown as ResolvedWorker
const preview = settings.worker as unknown as ResolvedWorker

/** Bindings that hold nothing and count nothing: two Workers may have the same. */
const HOLDS_NOTHING = ['assets', 'browser', 'images', 'ai', 'version-metadata']

/** What names a store or a counter, of a kind of binding; another kind has to be thought of first. */
function identityOf(binding: ResolvedWorker['env'][string]) {
  const fields = binding as Record<string, unknown>
  switch (binding.type) {
    case 'd1':
      return [fields.name, fields.id]
    case 'r2':
      return [fields.name]
    case 'rate-limit':
      return [fields.namespace]
    default:
      return null
  }
}

test('PRV-AC2: Given the settings of the preview site, When its stores and counters are read, Then not one is production’s', () => {
  const productions = Object.values(production.env).flatMap(
    (binding) => identityOf(binding) ?? [],
  )
  const kinds = new Set<string>()
  for (const [name, binding] of Object.entries(preview.env)) {
    if (['text', 'json', ...HOLDS_NOTHING].includes(binding.type)) continue
    const identity = identityOf(binding)
    expect(identity, `${name} is of a kind this test knows`).not.toBeNull()
    for (const part of identity!) expect(productions).not.toContain(part)
    kinds.add(binding.type)
  }
  expect([...kinds].toSorted()).toEqual(['d1', 'r2', 'rate-limit'])
  // Counts of use go to one dataset of the account.
  expect(preview.env).not.toHaveProperty('ANALYTICS')
})

test('PRV-AC2: Given the settings of the preview site, When its name, hosts and triggers are read, Then production’s are not among them and nothing runs by the clock', () => {
  expect(preview.name).toBe('slide-preview')
  expect(preview.domains).toEqual(['preview.slide.community'])
  expect(preview.triggers).toEqual([
    {
      type: 'fetch',
      pattern: '*-preview.slideusercontent.com/*',
      zone: 'slideusercontent.com',
    },
  ])
  // Cloudflare Access stands before the one host only.
  expect([preview.workersDev, preview.previewUrls]).toEqual([false, false])
  const variables = variablesOf(preview)
  expect(variables.ACCESS_AUD).not.toBe(variablesOf(production).ACCESS_AUD)
  const words = JSON.stringify(variables)
    .replaceAll('https://preview.slide.community', '')
    .replaceAll('https://*-preview.slideusercontent.com', '')
  expect(words).not.toMatch(/slide\.community|slideusercontent/)
})

test('PRV-AC2: Given the settings of production, When each of its modes is read, Then none is the preview site', () => {
  for (const mode of ['production', 'service-assets', 'preview']) {
    const { worker } = (
      service as unknown as (context: unknown) => typeof application
    )({ mode })
    expect(worker.name).not.toBe(preview.name)
    expect(JSON.stringify(worker)).not.toContain('slide-preview')
  }
})
