import { expect, test } from 'vitest'
import { slideColours } from '../site/design-tokens'
import { coloursOf, SLIDE_COLOURS } from './slide-colours'

test('F52-AC3, F52-AC4: Given slides whose authors chose no colours, When their pairs are read, Then each has the one it always had', () => {
  // These may never change: a slide is remembered by its colours.
  expect(
    Object.fromEntries(
      [
        '0f8fad5b-d9cb-469f-a165-70867728950e',
        '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
        'https://speakerdeck.com/someone/first',
        'https://www.docswell.com/s/someone/x',
      ].map((key) => [key, coloursOf(key)]),
    ),
  ).toEqual({
    '0f8fad5b-d9cb-469f-a165-70867728950e': 'strawberry-milk',
    '3f2504e0-4f89-41d3-9a0c-0305e82c3301': 'sakura-mochi',
    'https://speakerdeck.com/someone/first': 'blueberry',
    'https://www.docswell.com/s/someone/x': 'blueberry',
  })
})

test('F52-AC3: Given many slides, When their pairs are counted, Then every pair is used about as often', () => {
  const used = new Map<string, number>()
  for (let n = 0; n < 12_000; n += 1) {
    const pair = coloursOf(`deck-${n}`)
    used.set(pair, (used.get(pair) ?? 0) + 1)
  }
  expect([...used.keys()].sort()).toEqual([...SLIDE_COLOURS].sort())
  for (const count of used.values()) {
    expect(count).toBeGreaterThan(800)
    expect(count).toBeLessThan(1200)
  }
})

test('Given the pairs, When their values are read, Then no two are the same and each has two colours', () => {
  const values = SLIDE_COLOURS.map((name) => slideColours[name])
  expect(new Set(values.map(String)).size).toBe(12)
  for (const [author, reader] of values) expect(author).not.toBe(reader)
})
