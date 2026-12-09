/** The viewer's request that the slides turn one page (see TURN_MESSAGE in src/pages/script.ts, which the test keeps in step). */
export const TURN_TYPE = 'slide:turn'

type TurnFrame = {
  src: string
  dataset: { origin?: string }
  contentWindow: Pick<Window, 'postMessage'> | null
}

export function turnFrame(frame: TurnFrame, turn: 'previous' | 'next') {
  frame.contentWindow?.postMessage(
    { type: TURN_TYPE, turn },
    new URL(frame.dataset.origin ?? frame.src).origin,
  )
}
