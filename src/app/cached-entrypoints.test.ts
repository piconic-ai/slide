import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { resolvedWorker } from '../test-worker-config'

// `CachedEntrypoints` names its keys from the exports of worker-routes.ts,
// and the configuration names the classes Workers builds; this keeps the two
// lists the same, which the type alone does not (it also counts any other
// export of the file).
test('Given the entry file and the configuration, When their entrypoints are listed, Then each exported class is a named export of the configuration and the other way round', async () => {
  const source = await readFile('src/app/worker-routes.ts', 'utf8')
  const classes = [...source.matchAll(/^export class (\w+)/gm)].map(
    (found) => found[1],
  )
  const worker = (await resolvedWorker('production')) as unknown as {
    exports?: Record<string, unknown>
  }
  const named = Object.keys(worker.exports ?? {}).filter(
    (name) => name !== 'default',
  )
  expect(classes.toSorted()).toEqual(named.toSorted())
  expect(classes.length).toBeGreaterThan(0)
})
