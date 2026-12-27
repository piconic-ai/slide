import type { Lang } from '../site/i18n'

// One service-wide day for now: readers abroad see the Tokyo date too, until
// a reader's own time zone is worth the client-side formatting it needs.
const timeZone = 'Asia/Tokyo'

/**
 * A day as each screen language writes it: 2026年11月19日, Nov 19, 2026.
 * Every date a page shows goes through here, so none appears as ISO 8601.
 */
export const dayFormats: Readonly<Record<Lang, Intl.DateTimeFormat>> = {
  ja: new Intl.DateTimeFormat('ja-JP', { timeZone, dateStyle: 'long' }),
  en: new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium' }),
}

/** A day and the time of day, for the moment a limit lifts. */
export const dayTimeFormats: Readonly<Record<Lang, Intl.DateTimeFormat>> = {
  ja: new Intl.DateTimeFormat('ja-JP', {
    timeZone,
    dateStyle: 'long',
    timeStyle: 'short',
  }),
  en: new Intl.DateTimeFormat('en-US', {
    timeZone,
    dateStyle: 'medium',
    timeStyle: 'short',
  }),
}

const monthDayFormats: Readonly<Record<Lang, Intl.DateTimeFormat>> = {
  ja: new Intl.DateTimeFormat('ja-JP', {
    timeZone,
    month: 'long',
    day: 'numeric',
  }),
  en: new Intl.DateTimeFormat('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
  }),
}

const tokyoYear = new Intl.DateTimeFormat('en-US', {
  timeZone,
  year: 'numeric',
})

const dayKeys = new Intl.DateTimeFormat('sv-SE', { timeZone })
/** A day to sort and compare by, as 2026-12-27; no page shows it. */
export const dayKey = (date: number) => dayKeys.format(date)

export function noteDate(lang: Lang, date: number, now: number) {
  const formats =
    tokyoYear.format(date) === tokyoYear.format(now)
      ? monthDayFormats
      : dayFormats
  return formats[lang].format(date)
}

/** The same, with what tells the year apart from the day itself. */
export function dayParts(lang: Lang, date: number, now: number) {
  const day = monthDayFormats[lang].format(date)
  const [before = '', after = ''] = noteDate(lang, date, now).split(day)
  return { before, day, after }
}

const relativeFormats: Readonly<Record<Lang, Intl.RelativeTimeFormat>> = {
  ja: new Intl.RelativeTimeFormat('ja', { numeric: 'auto' }),
  en: new Intl.RelativeTimeFormat('en', { numeric: 'auto' }),
}
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/**
 * How long ago something was, as it is said: minutes or hours within a day, then
 * yesterday, and the day itself before that.
 */
export function timeAgo(lang: Lang, date: number, now: number): string {
  const say = relativeFormats[lang]
  const minutes = Math.max(1, Math.floor((now - date) / MINUTE))
  if (minutes < 60) return say.format(-minutes, 'minute')
  if (now - date < DAY) return say.format(-Math.floor(minutes / 60), 'hour')
  return dayFormats[lang].format(date) === dayFormats[lang].format(now - DAY)
    ? say.format(-1, 'day')
    : noteDate(lang, date, now)
}
