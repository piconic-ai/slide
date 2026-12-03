import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { unstable_readConfig } from 'wrangler'
import { globSync } from 'node:fs'

test('F17-AC19: Given service assets, when their route is installed, only the public service host can reach the asset Worker', () => {
  const config = unstable_readConfig({ config: 'wrangler.assets.jsonc' })
  expect(config.routes).toEqual([
    {
      pattern: 'slide.community/components/assets/*',
      zone_name: 'slide.community',
    },
  ])
  expect(config.workers_dev).toBe(false)
  expect(config.preview_urls).toBe(false)
  expect(config.main).toMatch(/src\/service-assets\/worker\.ts$/u)
  expect(config.r2_buckets).toEqual([
    { binding: 'ARCHIVE', bucket_name: 'slide-service-asset-archive' },
  ])
  expect(config.assets.not_found_handling).toBe('none')
})

test('Given the service asset package, when the files are staged, then every client file matches the main build and fixed URLs can be revalidated', async () => {
  const source = 'public/components/assets'
  const stage = 'dist/service-assets'
  const files = globSync('**/*.{js,css}', { cwd: source }).sort()
  expect(files.length).toBeGreaterThan(1)
  const staged = globSync('**/*.{js,css}', { cwd: stage }).sort()
  expect(staged).toEqual(files.map((file) => 'components/assets/' + file))
  for (const file of files)
    expect(await readFile(stage + '/components/assets/' + file)).toEqual(
      await readFile(source + '/' + file),
    )
  const headers = await readFile(stage + '/_headers', 'utf8')
  expect(headers).toContain(
    '/components/assets/router.js\n  Cache-Control: public, max-age=0, must-revalidate',
  )
  const { href } = JSON.parse(await readFile('dist/service-css.json', 'utf8'))
  expect(headers).toContain(
    href + '\n  Cache-Control: public, max-age=31536000, immutable',
  )
})
