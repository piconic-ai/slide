import { afterEach, expect, test, vi } from 'vitest'
import { observeReadingFullscreen } from './reading-fullscreen-client'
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
  for (const type of ['slide:page', 'slide:tap']) {
    send({ type }, {})
    send({ type }, undefined, 'https://deck.example')
  }
  for (const data of [null, {}, { type: 'unknown' }]) send(data)
  expect(postMessage.mock.calls).toEqual([
    [{ type: 'slide:reading', mode: 'fullscreen' }, 'https://original.example'],
  ])
})
test('F49-AC44: Given an observed deck, When a slide tap arrives, Then no error or reply is produced', () => {
  const { send, postMessage } = setup()
  postMessage.mockClear()
  expect(() => send({ type: 'slide:tap' })).not.toThrow()
  expect(postMessage).not.toHaveBeenCalled()
})
test('provisional H: Given an observed deck, When slide:page arrives, Then the frame receives fullscreen until cleanup sends off once', () => {
  const { send, postMessage, stop } = setup()
  send({ type: 'slide:page' })
  send({ type: 'slide:page' })
  send({ type: 'slide:tap' })
  stop()
  stop()
  send({ type: 'slide:page' })
  send({ type: 'slide:tap' })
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
  send({ type: 'slide:tap' })
  stop()
  expect(postMessage).not.toHaveBeenCalled()
})
