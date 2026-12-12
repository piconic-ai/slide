import { VERTICAL_READING_MESSAGE } from './reading-pages-client'
import { expect, it, vi } from 'vitest'
import {
  READING_MESSAGE,
  SIGN_MESSAGE,
  SIGN_REQUEST,
  TAP_MESSAGE,
  TURN_MESSAGE,
} from '../pages/script'
import { SIGN_REQUEST_TYPE, SIGN_TYPE } from './reading-flip-client'
import { observeReadingFullscreen } from './reading-fullscreen-client'
import { TURN_TYPE, turnFrame } from './page-nav-client'

it('Given the slide script, When it names the turn request, Then the viewer sends the same type', () => {
  expect(TURN_TYPE).toBe(TURN_MESSAGE)
})

it('F49-AC49: Given the slide script, When exchanging signatures, Then the viewer uses the same message types', () => {
  expect(SIGN_REQUEST_TYPE).toBe(SIGN_REQUEST)
  expect(SIGN_TYPE).toBe(SIGN_MESSAGE)
})

it('F49-AC52: Given a fullscreen viewer, When the deck sends the slide script tap message, Then the viewer ignores it', () => {
  expect(TAP_MESSAGE).toBe('slide:tap')
  const win = new EventTarget()
  const origin = 'https://slides.example'
  const source = { postMessage: vi.fn() }
  const deck = { src: origin, dataset: {}, contentWindow: source }
  vi.stubGlobal('window', win)
  try {
    const stop = observeReadingFullscreen(deck as unknown as HTMLIFrameElement)
    const callsBeforeTap = source.postMessage.mock.calls.length
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin,
        data: { type: TAP_MESSAGE },
      }),
    )
    expect(source.postMessage).toHaveBeenCalledTimes(callsBeforeTap)
    stop()
  } finally {
    vi.unstubAllGlobals()
  }
})

it.each([
  ['previous', 'https://slides.example', 'https://slides.example'],
  ['next', undefined, 'https://frame.example'],
] as const)(
  'Given a frame, When turning %s, Then the message targets its origin',
  (turn, origin, expected) => {
    const postMessage = vi.fn()
    turnFrame(
      {
        src: 'https://frame.example/deck',
        dataset: { origin },
        contentWindow: { postMessage },
      },
      turn,
    )
    expect(postMessage).toHaveBeenCalledWith(
      { type: 'slide:turn', turn },
      expected,
    )
  },
)

it('F49-AC16: Given the slide script, When enabling vertical reading, Then the viewer sends the vertical mode with the slide script’s message type', () => {
  expect(VERTICAL_READING_MESSAGE).toEqual({
    type: READING_MESSAGE,
    mode: 'vertical',
  })
})
