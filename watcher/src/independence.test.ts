import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { variableOf, type ResolvedWorker } from '../../src/worker-config'
import config from '../cloudflare.config'
import { parseTargets } from './watch-config'

/** One mode of the watcher's cloudflare.config.ts, resolved. */
async function resolvedWatcher(mode?: string): Promise<ResolvedWorker> {
  const resolved = (await config({ mode, command: 'build' } as never)) as {
    worker: ResolvedWorker
  }
  return resolved.worker
}

const types = (worker: ResolvedWorker) =>
  Object.values(worker.env).map((binding) => binding.type)

/** The watcher's own source files, tests left out. */
async function sources(dir = 'watcher/src'): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter(
      (entry) => entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts'),
    )
    .map((entry) => join(dir, entry.name))
}

test('F39-AC12: Given the watcher, When its imports are read, Then it reads nothing of the service: only its own files and packages', async () => {
  const imports: [string, string][] = []
  for (const path of await sources())
    for (const match of (await readFile(path, 'utf8')).matchAll(
      /(?:from|import)\s+['"]([^'"]+)['"]/g,
    ))
      imports.push([path, match[1]!])
  expect(imports.length).toBeGreaterThan(0)
  for (const [path, target] of imports)
    expect(
      target.startsWith('./') || target === 'zod',
      `${path} imports ${target}`,
    ).toBe(true)
})

test('F39-AC12: Given the watcher configuration, When it is read, Then it runs every five minutes, is not the service, and holds none of the service resources', async () => {
  const worker = await resolvedWatcher('production')
  expect(worker.name).toBe('slide-watcher')
  expect(worker.triggers).toEqual([
    { type: 'scheduled', schedule: '*/5 * * * *' },
  ])
  // Its own memory and its settings only: no D1, no R2, no routes, no assets.
  expect(types(worker).sort()).toEqual(['durable-object', 'json', 'json'])
  expect(worker.domains ?? []).toEqual([])
  expect(worker.assets).toBeUndefined()
  // It answers no request, so no public address is opened for it.
  expect(worker.workersDev).toBe(false)
  expect(worker.previewUrls).toBe(false)
  expect(worker.env.STATE).toMatchObject({
    type: 'durable-object',
    exportName: 'WatchState',
  })
})

test('F39-AC12: Given the addresses in the configuration, When they are read, Then top, viewer and content are all there', async () => {
  const worker = await resolvedWatcher('production')
  expect(parseTargets(variableOf(worker, 'WATCH_URLS'))).not.toBeNull()
})

test('F39-AC23: Given the configuration for checking the watcher, When it is read, Then it is a Worker of its own that watches addresses that cannot be opened, so the real watcher is never changed to test it', async () => {
  const real = await resolvedWatcher('production')
  const check = await resolvedWatcher('check')
  expect(check.name).toBe('slide-watcher-check')
  expect(check.name).not.toBe(real.name)
  expect(check.triggers).toEqual([
    { type: 'scheduled', schedule: '*/5 * * * *' },
  ])
  expect(check.workersDev).toBe(false)
  // Its memory is its own, not the real watcher's.
  expect(check.env.STATE).toMatchObject({ worker: 'slide-watcher-check' })
  const targets = parseTargets(variableOf(check, 'WATCH_URLS'))
  expect(targets).not.toBeNull()
  for (const address of Object.values(targets!))
    expect(new URL(address).hostname.endsWith('.invalid')).toBe(true)
  expect(types(check).sort()).toEqual(['durable-object', 'json', 'json'])
})
