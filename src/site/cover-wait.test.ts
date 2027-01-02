import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

test('F03-AC303: Given the styles of a slide that waits for its cover, When they are read, Then nothing changes but how much is seen of it, and nothing breathes for who wants no motion', async () => {
  const css = await readFile(
    new URL('./cover-wait.css', import.meta.url),
    'utf8',
  )
  const moving = [...css.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)]
  expect(moving.map(([, name]) => name)).toEqual([
    'cover-waits',
    'cover-breathes',
    'cover-names',
    'cover-comes',
  ])
  for (const [, name, frames] of moving)
    for (const [, property] of frames!.matchAll(/^\s*([\w-]+):/gm))
      expect(property).toBe(name === 'cover-names' ? 'color' : 'opacity')
  const breathes = [...css.matchAll(/cover-breathes 1\.6s/g)]
  expect(breathes).toHaveLength(1)
  expect(css.slice(0, breathes[0]!.index)).toMatch(
    /@media \(prefers-reduced-motion: no-preference\) \{\s*\[data-hold-name\]::before \{\s*animation: $/,
  )
})
