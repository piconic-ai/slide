import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { resolvedWorker } from '../src/test-worker-config'
import { globSync } from 'node:fs'
import { fixedServiceFiles } from './service-assets.mjs'

test('F17-AC19: Given service assets, when their route is installed, only the public service host can reach the asset Worker', async () => {
  const worker = await resolvedWorker('service-assets')
  expect(worker.triggers).toEqual([
    {
      type: 'fetch',
      pattern: 'slide.community/components/assets/*',
      zone: 'slide.community',
    },
    ...fixedServiceFiles.map((file) => ({
      type: 'fetch',
      pattern: 'slide.community/' + file,
      zone: 'slide.community',
    })),
  ])
  expect(worker.workersDev).toBe(false)
  expect(worker.previewUrls).toBe(false)
  expect(worker.entrypoint).toMatch(/src\/service-assets\/routes\.ts$/u)
  expect(
    Object.fromEntries(
      Object.entries(worker.env).filter(([, binding]) => binding.type === 'r2'),
    ),
  ).toEqual({ ARCHIVE: { type: 'r2', name: 'slide-service-asset-archive' } })
  expect(worker.assets?.notFoundHandling).toBe('none')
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
        '\n  ! Cache-Control\n  Cache-Control: public, max-age=0, must-revalidate',
    )
  const { href } = JSON.parse(await readFile('dist/service-css.json', 'utf8'))
  const css = await readFile(stage + href)
  const hash = createHash('sha256').update(css).digest('hex').slice(0, 20)
  expect(href).toBe(`/components/assets/app.${hash}.css`)
  // It names the sheet it is used with, so a change of either is a new name.
  const names = JSON.parse(await readFile('dist/name-faces-css.json', 'utf8'))
  expect(css.toString()).toContain(names.href)
  expect(headers).toContain(
    '/components/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
  )
  expect(headers).not.toContain(href + '\n')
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
