import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'
import { serviceCssInputs } from './service-css.mjs'

test('a utility used by a server-rendered feature is watched and generated, while test markup is excluded', async () => {
  const root = await mkdtemp(join(tmpdir(), 'slide-service-css-'))
  try {
    const feature = join(root, 'src', 'decks')
    await mkdir(feature, { recursive: true })
    await mkdir(join(root, 'public'))
    const page = join(feature, 'deck-page.tsx')
    const fixture = join(feature, 'deck-page.test.tsx')
    await writeFile(page, 'export const page = <div class="z-237" />')
    await writeFile(fixture, 'const fixture = <div class="z-239" />')
    const watched = serviceCssInputs(root)
    expect(watched).toContain(page)
    expect(watched).not.toContain(fixture)

    execFileSync(
      resolve('node_modules/.bin/unocss'),
      ['--config', resolve('uno.config.ts')],
      { cwd: root },
    )
    const css = await readFile(join(root, 'public/uno.css'), 'utf8')
    expect(css).toContain('.z-237{')
    expect(css).not.toContain('.z-239{')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('every stylesheet the sheet is built from is watched', async () => {
  const root = resolve('.')
  const source = await readFile(resolve('scripts/service-css.mjs'), 'utf8')
  const loaded = [...source.matchAll(/'\/?(src\/[^'*{]+\.(?:ts|css))'/g)].map(
    ([, file]) => resolve(root, file),
  )
  expect(loaded).toContain(resolve(root, 'src/share/slide-page-style.ts'))
  expect(serviceCssInputs(root)).toEqual(expect.arrayContaining(loaded))
})
