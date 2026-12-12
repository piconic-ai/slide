import { CONTROLS_AUTO_HIDE_MS } from './reading-screen'

export type ControlsTimerPort = {
  after(delay: number, callback: () => void): () => void
}

export function createControlsAutoHide(
  port: ControlsTimerPort,
  hide: () => void,
  delay = CONTROLS_AUTO_HIDE_MS,
): { arm(): void; cancel(): void } {
  let cancelPending: (() => void) | undefined
  function cancel() {
    cancelPending?.()
    cancelPending = undefined
  }
  return {
    arm() {
      cancel()
      cancelPending = port.after(delay, () => {
        cancelPending = undefined
        hide()
      })
    },
    cancel,
  }
}
