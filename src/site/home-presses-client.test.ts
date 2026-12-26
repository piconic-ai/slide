import { afterEach, expect, test, vi } from 'vitest'
import { rememberPress } from './home-presses-client'

afterEach(() => vi.unstubAllGlobals())

/** The address after a press, on a page where the list still stands or not. */
function after(href: string, isConnected: boolean) {
  const state = { slidePage: 'p1' }
  const replaceState = vi.fn()
  vi.stubGlobal('location', { href })
  vi.stubGlobal('history', { state, replaceState })
  rememberPress('posters', { isConnected } as Element)
  for (const [kept] of replaceState.mock.calls) expect(kept).toBe(state)
  return replaceState.mock.calls.map(([, , address]) => String(address))
}

test('F53-AC11: Given a press of "show more" on the top page, When what it asked for has come, Then the address has it, after the presses before', () => {
  expect(after('https://slide.example/', true)).toEqual([
    'https://slide.example/?more=p',
  ])
  expect(after('https://slide.example/?more=s&lang=en', true)).toEqual([
    'https://slide.example/?more=sp&lang=en',
  ])
})

test.each([
  ['the address is of another page', '/link/meet.example/1', true],
  ['the list is gone', '/', false],
])(
  'F53-AC11: Given a press of "show more", When %s by the time the answer comes, Then no address is changed',
  (_, path, isConnected) => {
    expect(after(`https://slide.example${path}`, isConnected)).toEqual([])
  },
)

test('F53-AC11: Given a browser that lets a page change its address no more, When a press is to be remembered, Then the page goes on', () => {
  vi.stubGlobal('location', { href: 'https://slide.example/' })
  vi.stubGlobal('history', {
    state: null,
    replaceState: () => {
      throw new Error('too often')
    },
  })
  const list = { isConnected: true } as Element
  expect(() => rememberPress('slides', list)).not.toThrow()
})
