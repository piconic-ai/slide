import { expect, test } from 'vitest'
import { nameWidth, widthDigits } from './name-width'

test.each([
  // Measured in Chromium 2026-12-26, in the service's own files at 100px.
  ['高校生 LT まつり 2026', 9.908],
  ['Berlin Demo Night #12', 10.084],
  ['しもきた LT ナイト #12', 10.026],
  ['YAPC::Tokyo 2026', 8.426],
  ['Café Zürich – Été', 7.74],
  ['ﾊﾝｶｸ ｶﾅ', 3.101],
  ['Vue Fes Japan 2026 「Ａ会場」', 14.14],
  ['WAVE & Type: “AV To” — #1', 12.215],
])(
  'F44-AC41: Given the name %s, When its width is worked out, Then it is what a browser gives, within a fiftieth and never less',
  (name, measured) => {
    const width = nameWidth(name)
    expect(width).toBeGreaterThanOrEqual(measured)
    expect(width).toBeLessThanOrEqual(measured * 1.02)
  },
)

test('Given letters written with their accents apart, When the width is worked out, Then it is that of the letters', () => {
  expect(nameWidth('Zu\u0308rich')).toBe(nameWidth('Zürich'))
  expect(nameWidth('か\u3099')).toBe(nameWidth('が'))
})

test('Given characters that neither face has, When the width is worked out, Then they are taken for wide', () => {
  expect(nameWidth('Привет')).toBe(5.93)
  expect(nameWidth('🎉')).toBe(1.39)
  expect(nameWidth('')).toBe(0.1)
  expect(nameWidth('長'.repeat(500))).toBe(99.99)
})

test.each([
  [99.99, [9, 9, 9, 9]],
  [14.03, [1, 4, undefined, 3]],
  [7, [undefined, 7, undefined, undefined]],
  [20.5, [2, undefined, 5, undefined]],
  [0.1, [undefined, undefined, 1, undefined]],
])(
  'Given a width of %d ems, When it is brought to the stylesheet, Then each digit has its attribute, and a zero has none',
  (width, digits) => {
    expect(Object.values(widthDigits(width))).toEqual(digits)
  },
)
