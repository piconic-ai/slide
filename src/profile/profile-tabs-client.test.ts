import { expect, test, vi } from 'vitest'
import {
  keepProfileTabInView,
  revealProfileTab,
  revealReachedTab,
} from './profile-tabs-client'

function strip(
  width: number,
  scrollWidth: number,
  link: { left: number; width: number } | null,
) {
  const row = Object.assign(new EventTarget(), {
    clientWidth: width,
    scrollWidth,
    scrollLeft: 35,
    getBoundingClientRect: vi.fn(() => ({ left: 20, width })),
    querySelector: (selector: string) =>
      selector === '[aria-current="page"]' && link
        ? { getBoundingClientRect: () => link }
        : null,
  })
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

test('F21-AC66: Given a strip shown before the faces of the service have come, When they come and the links grow wider, Then the open tab is brought into view again', async () => {
  const link = { left: 400, width: 80 }
  const row = strip(300, 700, link)
  await keepProfileTabInView(row as unknown as HTMLElement, async () => {
    link.left = 420
  })
  // Twice by the first width (270), then by the wider one (290).
  expect(row.scrollLeft).toBe(35 + 270 + 270 + 290)
})

test('F21-AC66: Given links that grow narrow and wide again while the faces come, When the browser moves the strip back for it, Then the open tab is brought into view again', async () => {
  const link = { left: 400, width: 80 }
  const row = strip(300, 700, link)
  await keepProfileTabInView(row as unknown as HTMLElement, async () => {
    // As far as the narrow links let it scroll.
    Object.assign(row, { scrollWidth: 500, scrollLeft: 200 })
    row.dispatchEvent(new Event('scroll'))
    row.scrollWidth = 760
    link.left = 640
  })
  expect(row.scrollLeft).toBe(200 + 510)
})

test('F21-AC66: Given a reader who moves the strip before the faces have come, When they come, Then the strip stays where the reader left it', async () => {
  const row = strip(300, 700, { left: 400, width: 80 })
  await keepProfileTabInView(row as unknown as HTMLElement, async () => {
    row.scrollLeft = 12
    row.dispatchEvent(new Event('scroll'))
  })
  expect(row.scrollLeft).toBe(12)
})

test('F21-AC66: Given a reader who moves the strip after the links changed width, When the faces come, Then the strip stays where the reader left it', async () => {
  const row = strip(300, 700, { left: 400, width: 80 })
  await keepProfileTabInView(row as unknown as HTMLElement, async () => {
    Object.assign(row, { scrollWidth: 760, scrollLeft: 12 })
    row.dispatchEvent(new Event('scroll'))
  })
  expect(row.scrollLeft).toBe(12)
})

test.each([
  ['the keyboard', true, 1],
  ['a press', false, 0],
] as const)(
  'F21-AC66: Given a link reached with %s, When it takes the focus, Then it is brought all the way into the strip only for the keyboard',
  (_, seen, times) => {
    const link = { matches: () => seen, scrollIntoView: vi.fn() }
    revealReachedTab({ target: link } as unknown as FocusEvent)
    expect(link.scrollIntoView).toHaveBeenCalledTimes(times)
  },
)
