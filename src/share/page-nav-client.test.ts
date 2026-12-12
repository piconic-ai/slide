import { VERTICAL_READING_MESSAGE } from './reading-pages-client'
import { expect, it, vi } from 'vitest'
import { READING_MESSAGE, TURN_MESSAGE } from '../pages/script'
import { TURN_TYPE, turnFrame } from './page-nav-client'

it('Given the slide script, When it names the turn request, Then the viewer sends the same type', () => {
  expect(TURN_TYPE).toBe(TURN_MESSAGE)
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
