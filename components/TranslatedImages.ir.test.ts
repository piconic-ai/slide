import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToTest } from '@barefootjs/test'
import { expect, test } from 'vitest'

test('F50-AC238: Given TranslatedImages, When compiled, Then only one hidden marker is rendered', () => {
  const source = readFileSync(
    resolve(__dirname, 'TranslatedImages.tsx'),
    'utf8',
  )
  const result = renderToTest(source, 'TranslatedImages.tsx')
  expect(result.errors).toEqual([])
  expect(result.signals).toEqual([])
  expect(result.root.tag).toBe('span')
  expect(result.root.props.hidden).toBe(true)
  expect(result.root.children).toEqual([])
})
