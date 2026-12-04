import { expect, test, vi } from 'vitest'
import { revealProfileTab } from './profile-tabs-client'

function strip(
  width: number,
  scrollWidth: number,
  link: { left: number; width: number } | null,
) {
  const row = {
    clientWidth: width,
    scrollWidth,
    scrollLeft: 35,
    getBoundingClientRect: vi.fn(() => ({ left: 20, width })),
    querySelector: (selector: string) =>
      selector === '[aria-current="page"]' && link
        ? { getBoundingClientRect: () => link }
        : null,
  }
  revealProfileTab(row as unknown as HTMLElement)
  return row
}

test.each([
  [320, 320, { left: 30, width: 80 }],
  [320, 600, null],
] as const)(
  'Given a %ipx strip with %ipx of links and no off-screen selection, then mounting leaves the existing scroll position alone',
  (width, scrollWidth, link) => {
    const row = strip(width, scrollWidth, link)
    expect(row.scrollLeft).toBe(35)
    expect(row.getBoundingClientRect).not.toHaveBeenCalled()
  },
)
test('Given a partially scrolled strip, when the chosen tab is to its right or left, then its centre moves to the middle of the strip', () => {
  expect(strip(300, 700, { left: 400, width: 80 }).scrollLeft).toBe(305)
  expect(strip(300, 700, { left: 100, width: 80 }).scrollLeft).toBe(5)
})
