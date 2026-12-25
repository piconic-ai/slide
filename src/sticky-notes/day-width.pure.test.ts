import { expect, it } from 'vitest'
import { DAY_WIDTH_STEPS, dayColumnWidth, dayWidthCss } from './day-width'

// Measured in Chromium at 15px, in the list's font.
const measured = {
  '12月13日': 61.4,
  '12月9日': 54.9,
  '2025年12月13日': 112.3,
  '2025年1月1日': 94.3,
  'Dec 13': 47,
  'Dec 9': 40.5,
  'Dec 13, 2025': 90.6,
  'Sep 30, 2025': 92.5,
} as const

it('F48-AC85: Given no day, when the width is asked, then there is none', () => {
  expect(dayColumnWidth([])).toBeNull()
  expect(dayColumnWidth([''])).toBeNull()
})

it('F48-AC85: Given each day measured in the browser, when the width is asked, then the step fits it and wastes less than 16px', () => {
  for (const [day, width] of Object.entries(measured)) {
    const step = dayColumnWidth([day])
    expect(step, day).not.toBeNull()
    expect(step!, day).toBeGreaterThanOrEqual(width)
    expect(step! - width, day).toBeLessThan(16)
  }
})

it('F48-AC85: Given several days, when the width is asked, then the widest sets it', () => {
  expect(dayColumnWidth(['12月9日', '2025年12月13日', '1月1日'])).toBe(
    dayColumnWidth(['2025年12月13日']),
  )
})

it('F48-AC85: Given a day wider than every step, when the width is asked, then it is the last step', () => {
  expect(dayColumnWidth(['2025年12月31日 2025年12月31日'])).toBe(128)
})

it('F48-AC85: Given the steps, when the styles are made, then each has one rule for every frame of the list, with the 8px gap added', () => {
  expect(dayWidthCss.split('\n')).toHaveLength(DAY_WIDTH_STEPS.length)
  expect(dayWidthCss).toContain(
    ":where(.notes-list[data-day-width='56']) .note-entry { margin-inline-end: 64px; }",
  )
  // A frame without a day (its slide is no longer shown) keeps the room too.
  expect(dayWidthCss).not.toContain(':has(time)')
})
