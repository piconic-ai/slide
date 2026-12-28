import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SET } from '../site/springs'
import { moveSlides } from './slide-room-client'

type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width'>
const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
})
// As at 1280×720, without notes and with them.
const WIDE = rect(174, 84, 932, 524)
const NARROW = rect(140, 84, 800, 450)

let isCalm = false
beforeEach(() => {
  isCalm = false
  vi.stubGlobal('matchMedia', () => ({ matches: isCalm }))
})
afterEach(() => vi.unstubAllGlobals())

/** The page of some slides, whose parts say where they are and take a motion. */
function pageOf(first: Rect, { hasRow = true, isFull = false } = {}) {
  let at = first
  const cancel = vi.fn()
  const part = () => ({
    getBoundingClientRect: () => at,
    animate: vi.fn((..._: unknown[]) => ({ cancel })),
  })
  const parts = {
    '.stage': part(),
    '.slide-discs': part(),
    '.viewer-nav': hasRow ? part() : null,
    '.slide-words': part(),
    '[data-pseudo-fullscreen]': isFull ? {} : null,
  }
  const page = {
    querySelector: (selector: keyof typeof parts) => parts[selector],
  } as unknown as Element
  const to = (next: Rect) => () => {
    at = next
  }
  return { page, parts, cancel, to, at: () => at }
}

test('F48-AC137: Given slides that make room for notes, When they do, Then they and their discs move from where they were, what stands under them goes along, and the notes come once there is room', () => {
  const { page, parts, to } = pageOf(WIDE)
  const notes = { animate: vi.fn(() => ({ cancel: vi.fn() })) }
  moveSlides(page, to(NARROW), notes as unknown as Element)
  const whole = { transformOrigin: '0 0', clipPath: 'inset(0 1px)', zIndex: 3 }
  expect(parts['.stage'].animate).toHaveBeenCalledExactlyOnceWith(
    [
      { transform: 'translate(34px, 0px) scale(1.165)', ...whole },
      { transform: 'none', ...whole },
    ],
    SET,
  )
  // The centre of each is a corner of the slides.
  expect(parts['.slide-discs'].animate.mock.calls).toEqual([
    [
      [
        { transform: 'translate(34px, 0px) scale(1.165)' },
        { transform: 'none' },
      ],
      { ...SET, pseudoElement: '::before' },
    ],
    [
      [
        { transform: 'translate(166px, 74px) scale(1.165)' },
        { transform: 'none' },
      ],
      { ...SET, pseudoElement: '::after' },
    ],
  ])
  expect(parts['.viewer-nav']!.animate).toHaveBeenCalledExactlyOnceWith(
    [
      { transform: 'translate(34px, 74px)', width: '932px' },
      { transform: 'none', width: '800px' },
    ],
    SET,
  )
  expect(parts['.slide-words'].animate).toHaveBeenCalledExactlyOnceWith(
    [{ transform: 'translate(34px, 74px)' }, { transform: 'none' }],
    SET,
  )
  expect(notes.animate).toHaveBeenCalledExactlyOnceWith(
    [{ opacity: 0 }, { opacity: 1 }],
    { ...SET, delay: 90, fill: 'backwards' },
  )
})

test('F48-AC137: Given a window so low that the slides keep their size, When they make room for notes, Then they move to the side', () => {
  const { page, parts, to } = pageOf(rect(240, 84, 800, 450))
  moveSlides(page, to(NARROW), null)
  expect(parts['.stage'].animate.mock.lastCall![0]).toMatchObject([
    { transform: 'translate(100px, 0px) scale(1)' },
    { transform: 'none' },
  ])
})

test('F48-AC137: Given slides on their way, When the place is closed again, Then they go back from where they are seen', () => {
  const { page, parts, cancel, to } = pageOf(WIDE, { hasRow: false })
  moveSlides(page, to(NARROW), null)
  // Half the way there, as the motion shows them.
  to(rect(157, 84, 866, 487))()
  moveSlides(page, to(WIDE), null)
  // The slides, the two discs and the words.
  expect(cancel).toHaveBeenCalledTimes(4)
  expect(parts['.stage'].animate.mock.lastCall![0]).toMatchObject([
    { transform: `translate(-17px, 0px) scale(${866 / 932})` },
    {},
  ])
})

test('F48-AC137: Given a reader who wants no motion, slides that keep their size, or some that fill the window, When the place opens, Then it is there at once', () => {
  for (const [calm, next, isFull] of [
    [true, NARROW, false],
    [false, WIDE, false],
    [false, NARROW, true],
  ] as const) {
    isCalm = calm
    const { page, parts, to, at } = pageOf(WIDE, { isFull })
    moveSlides(page, to(next), null)
    expect(at()).toBe(next)
    expect(parts['.stage'].animate).not.toHaveBeenCalled()
  }
})
