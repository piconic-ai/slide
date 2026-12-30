import { join } from 'node:path'
import { expect, test } from 'vitest'
import {
  ALL_TOOLS,
  builtOf,
  readBuilt,
  TOOLS_DIR,
} from '../preview/test-tool-output'
import { parseInventoryStructure } from './inventory'
import { DEFAULT_UPLOAD_LIMITS } from './limits'

/** The inventory a browser would send for these files; the hashes do not matter here. */
const inventoryOf = (files: ReadonlyMap<string, Buffer>) =>
  parseInventoryStructure({
    entry: 'index.html',
    files: [...files].map(([path, bytes]) => ({
      path,
      size: bytes.byteLength,
      sha256: 'a'.repeat(64),
    })),
  })

function expectWithinLimits(inventory: ReturnType<typeof inventoryOf>) {
  expect(inventory.files.length).toBeLessThanOrEqual(
    DEFAULT_UPLOAD_LIMITS.files,
  )
  expect(inventory.totalBytes).toBeLessThanOrEqual(
    DEFAULT_UPLOAD_LIMITS.deploymentBytes,
  )
  for (const file of inventory.files)
    expect(file.size).toBeLessThanOrEqual(DEFAULT_UPLOAD_LIMITS.fileBytes)
}

test.each(ALL_TOOLS)(
  'F22-AC6: Given the $slug fixture, When it is read as an upload, Then it is within the limits of one version',
  async (tool) => {
    expectWithinLimits(inventoryOf(await builtOf(tool)))
  },
)

test('A record of what happens now, not an expectation: the spec has not decided how these slides should behave (#694, open question 2). Given Slidev’s output as built, When it is read as an upload, Then `_redirects` is refused as a file type, and the rest is within the limits of one version (F22-AC6)', async () => {
  const built = await readBuilt(join(TOOLS_DIR, 'slidev', 'dist'))
  expect([...built.keys()]).toContain('_redirects')
  expect(() => inventoryOf(built)).toThrow('Unsupported static file type')
  built.delete('_redirects')
  const inventory = inventoryOf(built)
  expect(inventory.files.length).toBe(42)
  expectWithinLimits(inventory)
})
