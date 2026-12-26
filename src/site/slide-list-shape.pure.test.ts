import { expect, test } from 'vitest'
import { LIST_COVER_SIZES, NEW_SLIDE_SIZES } from './slide-list-shape'
import { toldIn } from './test-image-sizes'

/** How many covers stand in a row, and what is between them (DESIGN.md, "一覧"). */
function rowIn(width: number, height: number, phone: 1 | 2) {
  if (width <= 600) return { columns: phone, gap: 14 }
  const gap = Math.max(40, Math.min(width * 0.039, 60))
  const low = height <= 480
  if (low || width <= 760) return { columns: 2, gap }
  if (width >= 1680) return { columns: 5, gap }
  if (width >= 1100) return { columns: 4, gap }
  return { columns: height >= width ? 2 : 3, gap }
}

test.each([
  ['a list', LIST_COVER_SIZES, 1],
  ['the new slides of the top page', NEW_SLIDE_SIZES, 2],
] as const)(
  'F45-AC53, F44-AC52: Given %s, When a cover is wider than 240px in a window, Then the browser is told no less than its width, and hardly more',
  (_, sizes, phone) => {
    for (const height of [390, 700, 1000, 1400])
      for (let width = 320; width <= 2400; width += 20) {
        const { columns, gap } = rowIn(width, height, phone)
        const page = Math.min(width - (width <= 760 ? 36 : 60), 1400)
        const cover = (page - gap * (columns - 1)) / columns
        const told = toldIn(sizes, width, height)
        const at = `${width}x${height}: ${cover} told as ${told}`
        if (cover <= 240 && told === 120) continue
        expect(told, at).toBeGreaterThanOrEqual(cover - 0.5)
        // Wider than the smaller image is, the larger one is taken anyway.
        if (cover <= 480) expect(told, at).toBeLessThanOrEqual(cover * 1.08)
      }
  },
)
