export type ReadingScreen =
  | { kind: 'viewer' }
  | { kind: 'vertical' }
  | { kind: 'fullscreen'; controls: 'shown' | 'hidden' }

export type ReadingAction =
  | { kind: 'open-vertical' }
  | { kind: 'open-fullscreen' }
  | { kind: 'back' }
  | { kind: 'toggle-controls' }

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
    case 'toggle-controls':
      if (screen.kind !== 'fullscreen') return screen
      return {
        kind: 'fullscreen',
        controls: screen.controls === 'shown' ? 'hidden' : 'shown',
      }
  }
}
