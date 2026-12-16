import { expect, test } from 'vitest'
import type { StreamPage } from './stream-caps'
import { chunkPages } from './stream-chunks'
import { parseStreamRequest } from './stream-request'

const caps = { maxSentences: 3, maxSentenceChars: 4, maxTotalChars: 6 }
const large = {
  maxSentences: 201,
  maxSentenceChars: 2001,
  maxTotalChars: 10001,
}

function item(page: number, ...sentences: string[]): StreamPage {
  return { page, sentences }
}

test.each([
  { count: 0, sizes: [] },
  { count: 1, sizes: [1] },
  { count: 5, sizes: [5] },
  { count: 6, sizes: [5, 1] },
  { count: 11, sizes: [5, 5, 1] },
])(
  'F50-AC19: Given $count short pages, When grouped, Then the chunk sizes are $sizes',
  ({ count, sizes }) => {
    const pages = Array.from({ length: count }, (_, i) => item(count - i, 'a'))
    const { chunks, dropped } = chunkPages(pages, large)
    expect(chunks.map((chunk) => chunk.length)).toEqual(sizes)
    expect(chunks.flat()).toEqual(pages)
    expect(dropped).toEqual([])
  },
)

test.each([
  {
    given: 'exactly six code points',
    pages: [item(4, '😀😀😀'), item(2, 'abc')],
    limits: caps,
    groups: [[4, 2]],
    dropped: [],
  },
  {
    given: 'seven code points',
    pages: [item(4, '😀😀😀'), item(2, 'abcd')],
    limits: caps,
    groups: [[4], [2]],
    dropped: [],
  },
  {
    given: 'exactly three sentences',
    pages: [item(3, 'a', 'b'), item(1, 'c')],
    limits: caps,
    groups: [[3, 1]],
    dropped: [],
  },
  {
    given: 'four sentences',
    pages: [item(3, 'a', 'b'), item(1, 'c', 'd')],
    limits: caps,
    groups: [[3], [1]],
    dropped: [],
  },
  {
    given: 'a long sentence between short pages',
    pages: [item(7, 'a'), item(9, 'b'.repeat(2001)), item(2, 'c')],
    limits: large,
    groups: [[7], [9], [2]],
    dropped: [],
  },
  {
    given: 'a page with 201 sentences',
    pages: [item(5, ...Array<string>(201).fill('a')), item(1, 'b')],
    limits: large,
    groups: [[5], [1]],
    dropped: [],
  },
  {
    given: 'oversized pages between two short pages',
    pages: [
      item(4, 'a'),
      item(8, 'abcde'),
      item(3, 'abcd', 'abc'),
      item(6, 'a', 'b', 'c', 'd'),
      item(1, 'b'),
    ],
    limits: caps,
    groups: [[4, 1]],
    dropped: [8, 3, 6],
  },
  {
    given: 'a dropped page followed by a split and a short page',
    pages: [item(2, 'abcde'), item(5, 'abcd'), item(3, 'abc'), item(1, 'd')],
    limits: caps,
    groups: [[5], [3, 1]],
    dropped: [2],
  },
])(
  'F50-AC19: Given $given, When grouped, Then every page is accounted for in order and each request is accepted',
  ({ pages, limits, groups, dropped }) => {
    const result = chunkPages(pages, limits)
    expect(result.dropped).toEqual(dropped)
    const kept = result.chunks.flat()
    expect(kept.length + result.dropped.length).toBe(pages.length)
    expect(result.chunks.map((chunk) => chunk.map((p) => p.page))).toEqual(
      groups,
    )
    expect(kept).toEqual(
      pages.filter(({ page }) => !result.dropped.includes(page)),
    )
    for (const chunk of result.chunks) {
      const input = chunk.map(({ page, sentences }) => ({
        page,
        texts: sentences,
      }))
      const request = parseStreamRequest({ target: 'en', pages: input }, limits)
      expect(request).toEqual({ kind: 'ok', target: 'en', pages: chunk })
    }
  },
)
