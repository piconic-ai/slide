import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { keepInSight } from './notes-sight-client'

let resized = () => {}
let fonts: EventTarget
const disconnect = vi.fn()
let isReduced = false
beforeEach(() => {
  isReduced = false
  fonts = new EventTarget()
  vi.stubGlobal('document', { fonts })
  vi.stubGlobal('matchMedia', () => ({ matches: isReduced }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn()
      disconnect = disconnect
      constructor(callback: () => void) {
        resized = callback
      }
    },
  )
})
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

/** Notes of 60px, 10px apart, in a place of 200px that is scrolled as one asks. */
function place(count: number, here: number[]) {
  const all = Array.from({ length: count }, (_, n) => ({
    offsetTop: n * 70,
    offsetHeight: 60,
    isConnected: true,
  })) as HTMLElement[]
  const moves: ScrollToOptions[] = []
  const list = Object.assign(new EventTarget(), {
    querySelectorAll: (selector: string) =>
      selector === '[data-here="page"]' ? here.map((n) => all[n]) : [],
    scrollTop: 0,
    clientHeight: 200,
    scrollHeight: count * 70 - 10,
    scrollTo(move: ScrollToOptions) {
      moves.push(move)
      list.scrollTop = move.top!
    },
  })
  const sight = keepInSight(list as unknown as HTMLElement)
  return {
    ...sight,
    all,
    moves,
    list,
    scroll(top: number, touch = 'wheel') {
      list.scrollTop = top
      list.dispatchEvent(new Event(touch))
    },
    /** Another page is in view, with other notes. */
    turn(next: number[]) {
      here = next
      sight.settle(true)
    },
  }
}

test('F48-AC160: Given the notes of the page in view further down, When their place is there, and when the page turns, Then they are brought to where they are seen, and move only as it turns, unless the device shows no motion', () => {
  const { moves, turn } = place(10, [4, 5])
  resized()
  turn([8])
  isReduced = true
  turn([1])
  expect(moves).toEqual([
    { top: 222, behavior: 'auto' },
    { top: 432, behavior: 'smooth' },
    { top: 58, behavior: 'auto' },
  ])
})

test.each(['wheel', 'touchmove', 'pointerdown', 'focusin'])(
  'F48-AC145: Given more notes of the page in view than fit, When their reader comes to a later one (%s), Then whatever changes leaves them there, until the page turns, while else it is the first ones that are seen',
  (touch) => {
    const { moves, scroll, settle, turn } = place(12, [1, 2, 3, 4, 5, 6])
    const tops = () => moves.splice(0).map(({ top }) => top)
    resized()
    settle(false)
    expect(tops()).toEqual([58])
    // The last of the page is at the upper end, over those of the next one.
    scroll(420, touch)
    settle(false)
    resized()
    expect(tops()).toEqual([])
    turn([7, 8, 9, 10, 11])
    settle(false)
    expect(tops()).toEqual([478])
  },
)

test('F48-AC145: Given more notes of a page than fit, When one more is stuck there, Then it is seen at once, and stays there as the sheet leaves its place', () => {
  const { all, moves, show, settle } = place(10, [1, 2, 3, 4, 5, 6])
  show(all[6]!)
  resized()
  settle(false)
  expect(moves).toEqual([{ top: 292, behavior: 'auto' }])
})

test('F48-AC155: Given a note of another page that is stuck while the list has no place yet, When it gets one, and its letters come, Then the note is seen, until the page turns or it is deleted', () => {
  const { all, moves, list, show, settle, turn } = place(12, [1])
  const tops = () => moves.splice(0).map(({ top }) => top)
  list.scrollHeight = list.clientHeight = 0
  show(all[10]!)
  expect(tops()).toEqual([])
  Object.assign(list, { scrollHeight: 830, clientHeight: 200 })
  resized()
  expect(tops()).toEqual([572])
  // They take more lines.
  Object.assign(all[10]!, { offsetTop: 800 })
  fonts.dispatchEvent(new Event('loadingdone'))
  expect(tops()).toEqual([672])
  Object.assign(all[10]!, { isConnected: false })
  settle(false)
  expect(tops()).toEqual([58])
  turn([11])
  expect(tops()).toEqual([642])
})

test('F48-AC160: Given room for all the notes there are, or none on the page in view, When it turns, Then nothing is scrolled', () => {
  for (const [count, here] of [
    [2, [1]],
    [10, []],
  ] as const) {
    const { moves, turn } = place(count, [])
    turn([...here])
    expect(moves).toEqual([])
  }
})

test('Given the notes beside some slides, When the page ends, Then their place is not watched any more', () => {
  const { dispose, scroll, settle, moves } = place(12, [1, 2, 3, 4, 5, 6])
  dispose()
  expect(disconnect).toHaveBeenCalledOnce()
  fonts.dispatchEvent(new Event('loadingdone'))
  expect(moves).toEqual([])
  scroll(200)
  settle(false)
  expect(moves).toMatchObject([{ top: 58 }])
})
