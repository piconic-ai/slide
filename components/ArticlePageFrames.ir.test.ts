import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderToTest } from '@barefootjs/test'
import { expect, test } from 'vitest'

test('F26-AC122: Given ArticlePageFrames, When compiled, Then only a hidden marker is rendered', () => {
  const source = readFileSync(
    resolve(__dirname, 'ArticlePageFrames.tsx'),
    'utf8',
  )
  const result = renderToTest(source, 'ArticlePageFrames.tsx')
  expect(result.errors).toEqual([])
  expect(result.root.tag).toBe('span')
  expect(result.root.props.hidden).toBe(true)
  expect(result.root.aria.hidden).toBe('true')
  expect(result.root.children).toEqual([])
})
