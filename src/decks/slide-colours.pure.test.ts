import { expect, test } from 'vitest'
import { slideColours } from '../site/design-tokens'
import { coloursOf, SLIDE_COLOURS } from './slide-colours'

test('F52-AC3, F52-AC4: Given slides whose authors chose no colour, When their colours are read, Then each has the one it always had', () => {
  // These may never change: a slide is remembered by its colour.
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

test('F52-AC3: Given many slides, When their colours are counted, Then every colour is used about as often', () => {
  const used = new Map<string, number>()
  for (let n = 0; n < 12_000; n += 1) {
    const colour = coloursOf(`deck-${n}`)
    used.set(colour, (used.get(colour) ?? 0) + 1)
  }
  expect([...used.keys()].sort()).toEqual([...SLIDE_COLOURS].sort())
  for (const count of used.values()) {
    expect(count).toBeGreaterThan(800)
    expect(count).toBeLessThan(1200)
  }
})

test('Given the slide colours, When their values are read, Then all 12 colours are distinct', () => {
  const values = SLIDE_COLOURS.map((name) => slideColours[name])
  expect(new Set(values).size).toBe(12)
})
