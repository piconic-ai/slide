export type ReadingScreen =
  | { kind: 'viewer' }
  | { kind: 'vertical' }
  | { kind: 'fullscreen'; controls: 'shown' | 'hidden' }

export type ReadingAction =
  | { kind: 'open-vertical' }
  | { kind: 'open-fullscreen' }
  | { kind: 'back' }
  | { kind: 'show-controls' }
  | { kind: 'hide-controls' }

// How long fullscreen controls stay visible, in milliseconds.
export const CONTROLS_AUTO_HIDE_MS = 3000

const FULLSCREEN_ENTRY_CONTROLS = 'shown'

export function nextReadingScreen(
  screen: ReadingScreen,
  action: ReadingAction,
): ReadingScreen {
  switch (action.kind) {
    case 'open-vertical':
      return screen.kind === 'vertical' ? screen : { kind: 'vertical' }
    case 'open-fullscreen':
      return screen.kind === 'vertical'
        ? { kind: 'fullscreen', controls: FULLSCREEN_ENTRY_CONTROLS }
        : screen
    case 'back':
      return screen.kind === 'viewer' ? screen : { kind: 'viewer' }
    case 'show-controls':
    case 'hide-controls': {
      const controls = action.kind === 'show-controls' ? 'shown' : 'hidden'
      if (screen.kind !== 'fullscreen' || screen.controls === controls)
        return screen
      return { kind: 'fullscreen', controls }
    }
  }
}
