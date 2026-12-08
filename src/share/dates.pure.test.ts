import { expect, test } from 'vitest'
import { dayFormats, noteDate } from './dates'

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

test('F48-AC57: Given a UTC evening, a date heading shows the following Tokyo day in both languages', () => {
  expect(noteDate('ja', LATE, LATE)).toBe('11月20日')
  expect(noteDate('en', LATE, LATE)).toBe('Nov 20')
})

test('F48-AC57: Given midnight on New Year’s Day in Tokyo, only the preceding day includes its year', () => {
  const now = Date.UTC(2026, 11, 31, 15)
  expect(noteDate('ja', now - 1, now)).toBe('2026年12月31日')
  expect(noteDate('ja', now, now)).toBe('1月1日')
  expect(noteDate('en', now - 1, now)).toBe('Dec 31, 2026')
  expect(noteDate('en', now, now)).toBe('Jan 1')
})
