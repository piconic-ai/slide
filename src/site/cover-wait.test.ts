import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'

test('F03-AC260: Given the styles of a slide that waits for its cover, When they are read, Then nothing moves but by transform and opacity, and nothing beats for who wants no motion', async () => {
  const css = await readFile(
    new URL('./cover-wait.css', import.meta.url),
    'utf8',
  )
  const moving = [...css.matchAll(/@keyframes ([\w-]+) \{([\s\S]*?)\n\}/g)]
  expect(moving.map(([, name]) => name)).toEqual([
    'cover-waits',
    'cover-beats',
    'cover-names',
    'cover-grounds',
    'cover-lands',
  ])
  for (const [, name, frames] of moving)
    for (const [, property] of frames!.matchAll(/^\s*([\w-]+):/gm))
      expect(property).toMatch(
        name === 'cover-grounds'
          ? /^background-color$/
          : /^(transform|opacity|visibility|animation-timing-function)$/,
      )
  const beats = [...css.matchAll(/cover-beats 1\.3s/g)]
  expect(beats).toHaveLength(1)
  expect(css.slice(0, beats[0]!.index)).toMatch(
    /@media \(prefers-reduced-motion: no-preference\) \{\s*\[data-hold-name\]::before \{\s*animation:\s*cover-waits 9\.7s 0\.3s,\s*$/,
  )
})
