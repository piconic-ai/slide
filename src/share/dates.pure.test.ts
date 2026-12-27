import { expect, test } from 'vitest'
import { dayFormats, noteDate, timeAgo } from './dates'

// 2026-11-19T15:30:00Z is already the 20th in Tokyo.
const LATE = Date.UTC(2026, 10, 19, 15, 30)

test('Given a moment, When it is written in Japanese, Then it reads as 年月日 on the Tokyo calendar', () => {
  expect(dayFormats.ja.format(Date.UTC(2026, 10, 19, 3))).toBe('2026年11月19日')
  expect(dayFormats.ja.format(LATE)).toBe('2026年11月20日')
})

test('Given a moment, When it is written in English, Then it reads as a short month, day and year on the Tokyo calendar', () => {
  expect(dayFormats.en.format(LATE)).toBe('Nov 20, 2026')
})

test.each([0, Date.UTC(1999, 11, 31, 15)])(
  'Given the moment %d, When it is written, Then no ISO 8601 text shows in either language',
  (moment) => {
    for (const format of Object.values(dayFormats))
      expect(format.format(moment)).not.toMatch(/\d{4}-\d{2}-\d{2}|T\d{2}:/)
  },
)

test('F48-AC97: Given a UTC evening, a date heading shows the following Tokyo day in both languages', () => {
  expect(noteDate('ja', LATE, LATE)).toBe('11月20日')
  expect(noteDate('en', LATE, LATE)).toBe('Nov 20')
})

test('F48-AC97: Given midnight on New Year’s Day in Tokyo, only the preceding day includes its year', () => {
  const now = Date.UTC(2026, 11, 31, 15)
  expect(noteDate('ja', now - 1, now)).toBe('2026年12月31日')
  expect(noteDate('ja', now, now)).toBe('1月1日')
  expect(noteDate('en', now - 1, now)).toBe('Dec 31, 2026')
  expect(noteDate('en', now, now)).toBe('Jan 1')
})

const NOW = Date.parse('2026-12-27T21:00:00+09:00')
const MINUTE = 60_000
const HOUR = 60 * MINUTE

test.each([
  [-5 * MINUTE, '1 分前', '1 minute ago'],
  [0, '1 分前', '1 minute ago'],
  [59 * MINUTE + 59_999, '59 分前', '59 minutes ago'],
  [HOUR, '1 時間前', '1 hour ago'],
  [24 * HOUR - 1, '23 時間前', '23 hours ago'],
  [24 * HOUR, '昨日', 'yesterday'],
  // The day before in Tokyo, from its first moment on.
  [45 * HOUR, '昨日', 'yesterday'],
  [45 * HOUR + 1, '12月25日', 'Dec 25'],
  [360 * 24 * HOUR, '1月1日', 'Jan 1'],
  [361 * 24 * HOUR, '2025年12月31日', 'Dec 31, 2025'],
])(
  'F20-AC22: Given something %i ms ago, When it is told, Then the last day is told in minutes and hours, then yesterday, and then the day',
  (ago, ja, en) => {
    expect(timeAgo('ja', NOW - ago, NOW)).toBe(ja)
    expect(timeAgo('en', NOW - ago, NOW)).toBe(en)
  },
)
