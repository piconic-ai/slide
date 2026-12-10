import { expect, test } from 'vitest'
import { COVER_SQUARES, coverShades } from './cover-pattern'

test('F30-AC23: Given a seed, When the shades are drawn twice, Then they are the same 32 shades of three, and another seed draws others', () => {
  const shades = coverShades(42)
  expect(shades).toEqual(coverShades(42))
  expect(shades).toHaveLength(COVER_SQUARES)
  for (const shade of shades) expect([0, 1, 2]).toContain(shade)
  expect(coverShades(43)).not.toEqual(shades)
  expect(new Set(coverShades(1)).size).toBeGreaterThan(1)
})
