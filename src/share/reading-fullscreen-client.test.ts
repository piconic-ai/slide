import { afterEach, expect, test, vi } from 'vitest'
import {
  observeReadingFullscreen,
  turnReadingDeck,
} from './reading-fullscreen-client'
afterEach(() => vi.unstubAllGlobals())
function setup(connected = true, origin?: string) {
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  const postMessage = vi.fn()
  const source = connected ? { postMessage } : null
  const deck = {
    src: 'https://deck.example/slides',
    dataset: { origin },
    contentWindow: source,
  } as unknown as HTMLIFrameElement
  const onTap = vi.fn()
  const stop = observeReadingFullscreen(deck, { onTap })
  const send = (
    data: unknown,
    from: unknown = source,
    senderOrigin = new URL(origin || deck.src).origin,
  ) =>
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        data,
        source: from,
        origin: senderOrigin,
      }),
    )
  return { send, postMessage, onTap, stop }
}
test('F49-AC23: Given an observed deck, When messages have a different source, origin or type, Then they are ignored', () => {
  const { send, postMessage, onTap } = setup(
    true,
    'https://original.example/slides',
  )
  for (const type of ['slide:page', 'slide:tap']) {
    send({ type }, {})
    send({ type }, undefined, 'https://deck.example')
  }
  for (const data of [null, {}, { type: 'unknown' }]) send(data)
  expect(postMessage.mock.calls).toEqual([
    [{ type: 'slide:reading', mode: 'fullscreen' }, 'https://original.example'],
  ])
  expect(onTap).not.toHaveBeenCalled()
})
test('F49-AC24: Given an observed deck, When pages and taps arrive before and after cleanup, Then only active messages count and off is sent once', () => {
  const { send, postMessage, onTap, stop } = setup()
  send({ type: 'slide:page' })
  send({ type: 'slide:page' })
  send({ type: 'slide:tap' })
  expect(onTap).toHaveBeenCalledTimes(1)
  stop()
  stop()
  send({ type: 'slide:page' })
  send({ type: 'slide:tap' })
  expect(onTap).toHaveBeenCalledTimes(1)
  expect(postMessage.mock.calls).toEqual(
    ['fullscreen', 'fullscreen', 'fullscreen', 'off'].map((mode) => [
      { type: 'slide:reading', mode },
      'https://deck.example',
    ]),
  )
})
test('F49-AC23: Given a missing content window, When observing, receiving and stopping, Then no message or tap is delivered', () => {
  const { send, postMessage, onTap, stop } = setup(false)
  send({ type: 'slide:tap' })
  stop()
  expect(postMessage).not.toHaveBeenCalled()
  expect(onTap).not.toHaveBeenCalled()
})

test.each(['previous', 'next'] as const)(
  'F49-AC26 F49-AC27: Given a viewer deck, When turning %s, Then its window receives the direction at its origin',
  (turn) => {
    const postMessage = vi.fn()
    const frame = {
      src: 'https://deck.example/slides',
      dataset: {},
      contentWindow: { postMessage },
    }
    const querySelector = vi.fn().mockReturnValue(frame)
    const closest = vi.fn().mockReturnValue({ querySelector })
    turnReadingDeck({ closest } as unknown as HTMLElement, turn)
    expect(closest).toHaveBeenCalledWith('.viewer')
    expect(querySelector).toHaveBeenCalledWith('iframe#deck')
    expect(postMessage.mock.calls).toEqual([
      [{ type: 'slide:turn', turn }, 'https://deck.example'],
    ])
  },
)
test.each([null, { querySelector: () => null }])(
  'F49-AC26: Given no viewer or deck, When turning a page, Then the action is harmless',
  (viewer) => {
    expect(() =>
      turnReadingDeck(
        { closest: () => viewer } as unknown as HTMLElement,
        'next',
      ),
    ).not.toThrow()
  },
)
