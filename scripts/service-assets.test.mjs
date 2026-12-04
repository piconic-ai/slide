import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { unstable_readConfig } from 'wrangler'
import { globSync } from 'node:fs'
import { fixedServiceFiles } from './service-assets.mjs'

test('F17-AC19: Given service assets, when their route is installed, only the public service host can reach the asset Worker', () => {
  const config = unstable_readConfig({ config: 'wrangler.assets.jsonc' })
  expect(config.routes).toEqual([
    {
      pattern: 'slide.community/components/assets/*',
      zone_name: 'slide.community',
    },
    ...fixedServiceFiles.map((file) => ({
      pattern: 'slide.community/' + file,
      zone_name: 'slide.community',
    })),
  ])
  expect(config.workers_dev).toBe(false)
  expect(config.preview_urls).toBe(false)
  expect(config.main).toMatch(/src\/service-assets\/routes\.ts$/u)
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
  const staged = globSync('components/assets/**/*.{js,css}', {
    cwd: stage,
  }).sort()
  expect(staged).toEqual(files.map((file) => 'components/assets/' + file))
  for (const file of files)
    expect(await readFile(stage + '/components/assets/' + file)).toEqual(
      await readFile(source + '/' + file),
    )
  const headers = await readFile(stage + '/_headers', 'utf8')
  for (const file of ['router.js', 'picture-client.js'])
    expect(headers).toContain(
      '/components/assets/' +
        file +
        '\n  Cache-Control: public, max-age=0, must-revalidate',
    )
  const { href } = JSON.parse(await readFile('dist/service-css.json', 'utf8'))
  const css = await readFile(stage + href)
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 20)
  expect(href).toBe(`/components/assets/app.${hash}.css`)
  expect(headers).toContain(
    href + '\n  Cache-Control: public, max-age=31536000, immutable',
  )
})

test('the direct root routes serve the same fixed files as the main app and revalidate on reuse', async () => {
  const stage = 'dist/service-assets'
  const headers = await readFile(stage + '/_headers', 'utf8')
  const rootFiles = globSync('*', { cwd: stage, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '_headers')
    .map((entry) => entry.name)
  expect(rootFiles.sort()).toEqual([...fixedServiceFiles].sort())
  for (const file of rootFiles) {
    expect(await readFile(stage + '/' + file)).toEqual(
      await readFile('public/' + file),
    )
    expect(headers).toContain(
      '/' + file + '\n  Cache-Control: public, max-age=0, must-revalidate',
    )
  }
})
