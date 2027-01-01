import { expect, test } from 'vitest'
import { LIST_COVER_SIZES, NEW_SLIDE_SIZES } from './slide-list-shape'
import { toldIn } from './test-image-sizes'

/**
 * How many covers stand in a row, and what is between them (DESIGN.md, "一覧"): less
 * where the faces of their authors stand there too.
 */
function rowIn(width: number, height: number, faces: boolean) {
  if (width <= 600) return { columns: 1, gap: 0 }
  const gap = faces
    ? Math.max(20, Math.min(width * 0.02, 34))
    : Math.max(40, Math.min(width * 0.039, 60))
  const low = height <= 480
  if (low || width <= 760) return { columns: 2, gap }
  if (width >= 1680) return { columns: 5, gap }
  if (width >= 1100) return { columns: 4, gap }
  return { columns: height >= width ? 2 : 3, gap }
}

type Kind = Readonly<{ faces: boolean; inRow: boolean }>

/** How wide a cover is in a window. */
function coverIn(width: number, height: number, { faces, inRow }: Kind) {
  const { columns, gap } = rowIn(width, height, faces)
  const page = Math.min(width - (width <= 760 ? 36 : 60), 1400)
  const room =
    inRow && width <= 760
      ? Math.min(page - 38, 420)
      : (page - gap * (columns - 1)) / columns
  if (!faces) return room
  // It stands in by the half of the face that looks out (F03-AC301).
  const half = Math.max(10, Math.min((6 + room * 0.05) / 1.05, 26))
  return room - (width <= 760 ? 26 : half)
}

test.each([
  ['a list', LIST_COVER_SIZES, { faces: true, inRow: false }],
  [
    'the slides of one person, without faces',
    LIST_COVER_SIZES,
    { faces: false, inRow: false },
  ],
  // In a row that moves sideways, beside what shows of the next (F44-AC60).
  [
    'the new slides of the top page',
    NEW_SLIDE_SIZES,
    { faces: true, inRow: true },
  ],
] as const)(
  'F45-AC53, F44-AC52: Given %s, When a cover is wider than 240px in a window, Then the browser is told no less than its width, and hardly more',
  (_, sizes, kind) => {
    for (const height of [390, 700, 1000, 1400])
      for (let width = 320; width <= 2400; width += 20) {
        const cover = coverIn(width, height, kind)
        const told = toldIn(sizes, width, height)
        const at = `${width}x${height}: ${cover} told as ${told}`
        expect(told, at).toBeGreaterThanOrEqual(cover - 0.5)
        // Wider than the smaller image is, the larger one is taken anyway.
        if (cover <= 480) expect(told, at).toBeLessThanOrEqual(cover * 1.13)
      }
  },
)
