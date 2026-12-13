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
  const stop = observeReadingFullscreen(deck)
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
  return { send, postMessage, stop }
}
test('provisional H: Given an observed deck, When messages have a different source, origin or type, Then they are ignored', () => {
  const { send, postMessage } = setup(true, 'https://original.example/slides')
  for (const type of ['slide:page', 'slide:unknown']) {
    send({ type }, {})
    send({ type }, undefined, 'https://deck.example')
  }
  for (const data of [null, {}, { type: 'unknown' }]) send(data)
  expect(postMessage.mock.calls).toEqual([
    [{ type: 'slide:reading', mode: 'fullscreen' }, 'https://original.example'],
  ])
})
test('F49-AC52: Given an observed deck, When an unknown message arrives, Then no error or reply is produced', () => {
  const { send, postMessage } = setup()
  postMessage.mockClear()
  expect(() => send({ type: 'slide:unknown' })).not.toThrow()
  expect(postMessage).not.toHaveBeenCalled()
})
test('provisional H: Given an observed deck, When slide:page arrives, Then the frame receives fullscreen until cleanup sends off once', () => {
  const { send, postMessage, stop } = setup()
  send({ type: 'slide:page' })
  send({ type: 'slide:page' })
  send({ type: 'slide:unknown' })
  stop()
  stop()
  send({ type: 'slide:page' })
  send({ type: 'slide:unknown' })
  expect(postMessage.mock.calls).toEqual(
    ['fullscreen', 'fullscreen', 'fullscreen', 'off'].map((mode) => [
      { type: 'slide:reading', mode },
      'https://deck.example',
    ]),
  )
})
test('provisional H: Given a missing content window, When observation starts, messages arrive and observation stops, Then no reading mode is sent', () => {
  const { send, postMessage, stop } = setup(false)
  send({ type: 'slide:page' })
  send({ type: 'slide:unknown' })
  stop()
  expect(postMessage).not.toHaveBeenCalled()
})

test.each(['previous', 'next'] as const)(
  'Given a viewer deck, When turning %s, Then the deck receives the requested turn',
  (turn) => {
    const postMessage = vi.fn()
    const deck = {
      src: 'https://deck.example/slides',
      dataset: {},
      contentWindow: { postMessage },
    }
    const viewer = {
      querySelector: (selector: string) =>
        selector === 'iframe#deck' ? deck : null,
    }
    const from = {
      closest: (selector: string) => (selector === '.viewer' ? viewer : null),
    } as unknown as HTMLElement
    turnReadingDeck(from, turn)
    expect(postMessage.mock.calls).toEqual([
      [{ type: 'slide:turn', turn }, 'https://deck.example'],
    ])
  },
)

test('Given no viewer or deck, When turning a page, Then the request is ignored', () => {
  for (const viewer of [null, { querySelector: () => null }]) {
    const from = { closest: () => viewer } as unknown as HTMLElement
    expect(() => turnReadingDeck(from, 'next')).not.toThrow()
  }
})
