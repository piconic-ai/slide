import { expect, it } from 'vitest'
import {
  nextReadingHold,
  nextReadingTranslation,
  readingTranslationPages,
  readingTranslationView,
  type ReadingTranslation,
} from './reading-translation'
import { readingWindow } from './reading-window'

it.each(['page', 'load'] as const)(
  'F50-AC79: Given a lazy frame When %s comes first Then only the first signal sets the four-second deadline',
  (first) => {
    const hold = nextReadingHold({ kind: 'loading' }, first, 8000)
    expect(hold).toEqual({ kind: 'holding', deadline: 12000 })
    const later = nextReadingHold(
      hold,
      first === 'page' ? 'load' : 'page',
      9000,
    )
    expect(nextReadingHold(later, 'timeout', 11999)).toEqual(hold)
    expect(nextReadingHold(later, 'timeout', 12000)).toEqual({
      kind: 'visible',
    })
  },
)

it('F50-AC77 F50-AC80: Given a released frame When another page signal arrives Then it remains visible', () => {
  const hold = nextReadingHold({ kind: 'loading' }, 'page', 0)
  const released = nextReadingHold(hold, 'release', 100)
  expect(released).toEqual({ kind: 'visible' })
  expect(nextReadingHold(released, 'page', 200)).toEqual(released)
})

it('F50-AC79: Given a frame still loading When a timeout arrives Then the wait has not started', () => {
  expect(nextReadingHold({ kind: 'loading' }, 'timeout', 8000)).toEqual({
    kind: 'loading',
  })
})

const column = { count: 30, stride: 100, scrollTop: 0, viewportHeight: 200 }
const range = { first: 1, last: 7 }
const view = { top: 3, bottom: 4, since: 100 }
const queued = (page: number): ReadingTranslation => ({
  kind: 'queued',
  page,
  id: String(page),
  texts: ['Hello'],
})

it.each([
  ['the first two pages', {}, 1, 2],
  ['one more pixel', { viewportHeight: 201 }, 1, 3],
  ['space above the first page', { scrollTop: -12, viewportHeight: 212 }, 1, 2],
  ['the end of the column', { scrollTop: 2890 }, 29, 30],
  ['only one page', { count: 1 }, 1, 1],
] as const)(
  'F50-AC82: Given %s When locating the edges Then both pages are within the column',
  (_, input, top, bottom) => {
    expect(readingTranslationView({ ...column, ...input }, null, 10)).toEqual({
      top,
      bottom,
      since: 10,
    })
  },
)

it.each([
  { count: 0 },
  { count: 1.5 },
  { stride: 0 },
  { scrollTop: NaN },
  { viewportHeight: -1 },
])(
  'F50-AC83: Given invalid dimensions %j When locating the edges Then there is no view',
  (input) =>
    expect(
      readingTranslationView({ ...column, ...input }, view, 700),
    ).toBeNull(),
)

it('F50-AC82: Given a stable view When 600ms elapse Then visible pages precede nearby pages and retained extras stay out', () => {
  const frames = [8, 7, 6, 5, 4, 3, 2, 1, 3, 0, 1.5].map(queued)
  const same = readingTranslationView(
    { ...column, scrollTop: 200.5 },
    view,
    699,
  )
  expect(readingTranslationPages(same, range, frames, 699)).toEqual([])
  expect(readingTranslationPages(same, range, frames, 700)).toEqual([
    3, 4, 2, 5, 1, 6, 7,
  ])
})

it.each([
  [199, 201],
  [200, 201],
])(
  'F50-AC83: Given a viewport at %i with height %i When just one edge changes Then the wait restarts',
  (scrollTop, viewportHeight) => {
    const changed = readingTranslationView(
      { ...column, scrollTop, viewportHeight },
      view,
      700,
    )
    expect(readingTranslationPages(changed, range, [queued(3)], 1299)).toEqual(
      [],
    )
    expect(readingTranslationPages(changed, range, [queued(3)], 1300)).toEqual([
      3,
    ])
  },
)

it('F50-AC83: Given a queued page outside the window When it returns Then it must qualify again', () => {
  const frames = [queued(3)]
  const away = readingTranslationView({ ...column, scrollTop: 800 }, view, 500)
  expect(
    readingTranslationPages(away, { first: 7, last: 13 }, frames, 1100),
  ).toEqual([])
  const back = readingTranslationView({ ...column, scrollTop: 200 }, away, 1200)
  expect(readingTranslationPages(back, range, frames, 1200)).toEqual([])
  expect(readingTranslationPages(back, range, frames, 1800)).toEqual([3])
})

it('F50-AC83: Given reversed edges When the wait expires Then no page is eligible', () => {
  expect(
    readingTranslationPages({ ...view, top: 5 }, range, [queued(4)], 700),
  ).toEqual([])
})

it('F50-AC83: Given 30 pages When scrolling at ten pages per second Then only the two stops qualify', () => {
  const frames = Array.from({ length: 30 }, (_, i) => queued(i + 1))
  const screen = { ...column, stride: 213.375, viewportHeight: 788 }
  const at = (scrollTop: number) => ({ ...screen, scrollTop })
  let current = readingTranslationView(screen, null, 0)
  expect(
    readingTranslationPages(current, readingWindow(screen), frames, 600),
  ).toEqual([1, 2, 3, 4, 5, 6, 7])
  for (let i = 1; i <= 26; i++) {
    const input = at(i * screen.stride)
    const now = 600 + i * 100
    current = readingTranslationView(input, current, now)
    expect(
      readingTranslationPages(current, readingWindow(input), frames, now),
    ).toEqual([])
  }
  const end = at(30 * screen.stride + 56 - screen.viewportHeight)
  current = readingTranslationView(end, current, 3300)
  expect(
    readingTranslationPages(current, readingWindow(end), frames, 3900),
  ).toEqual([27, 28, 29, 30, 26, 25])
})

const request = { page: 3, id: '3' }
const start = { kind: 'waiting-page' } as const
const waiting = nextReadingTranslation(start, { kind: 'page', ...request })
const ready = nextReadingTranslation(waiting, {
  kind: 'text',
  ...request,
  texts: ['Hello'],
})
const sent = nextReadingTranslation(ready, { kind: 'sent', ...request })
const answer = { kind: 'answer', ...request, texts: ['こんにちは'] } as const
const applying = nextReadingTranslation(sent, answer)
const shown = nextReadingTranslation(applying, { kind: 'applied', ...request })

it('F50-AC73: Given matching page text When the answer arrives Then only acknowledgement marks the translation shown', () => {
  expect(waiting).toEqual({ kind: 'waiting-text', ...request })
  expect(ready).toEqual(queued(3))
  expect(sent).toEqual({ kind: 'waiting-answer', ...request })
  expect(applying).toEqual({
    kind: 'applying',
    ...request,
    texts: answer.texts,
  })
  expect(shown).toEqual({ kind: 'translated', page: 3 })
})

it('F50-AC76: Given duplicate pages When one is pending or already translated Then it is not sent again', () => {
  for (const frame of [sent, applying, shown]) {
    expect(
      readingTranslationPages(view, range, [ready, frame, queued(4)], 700),
    ).toEqual([4])
  }
})

it('F50-AC75: Given a stale or unexpected answer When it arrives Then the frame stays unchanged', () => {
  for (const state of [start, waiting, ready, applying, shown]) {
    expect(nextReadingTranslation(state, answer)).toEqual(state)
  }
  expect(nextReadingTranslation(sent, { ...answer, id: 'old' })).toEqual(sent)
  expect(nextReadingTranslation(sent, { ...answer, page: 4 })).toEqual(sent)
})

it('F50-AC81: Given no text or a failed request When the frame receives no translation Then it shows the original', () => {
  const original = { kind: 'original', page: 3 }
  expect(
    nextReadingTranslation(waiting, { kind: 'text', ...request, texts: [] }),
  ).toEqual(original)
  expect(nextReadingTranslation(sent, { ...answer, texts: null })).toEqual(
    original,
  )
})
