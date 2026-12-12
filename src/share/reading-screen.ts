export type ReadingScreen =
  | { kind: 'viewer' }
  | { kind: 'vertical' }
  | { kind: 'fullscreen'; menu: 'open' | 'closed'; paging: 'shown' | 'hidden' }

export type ReadingAction =
  | { kind: 'open-vertical' }
  | { kind: 'open-fullscreen' }
  | { kind: 'back' }
  | { kind: 'open-menu' }
  | { kind: 'close-menu' }
  | { kind: 'toggle-paging' }

function setMenu(
  screen: ReadingScreen,
  menu: 'open' | 'closed',
): ReadingScreen {
  if (screen.kind !== 'fullscreen' || screen.menu === menu) return screen
  return { ...screen, menu }
}

export function nextReadingScreen(
  screen: ReadingScreen,
  action: ReadingAction,
): ReadingScreen {
  switch (action.kind) {
    case 'open-vertical':
      return screen.kind === 'vertical' ? screen : { kind: 'vertical' }
    case 'open-fullscreen':
      return screen.kind === 'vertical'
        ? { kind: 'fullscreen', menu: 'closed', paging: 'hidden' }
        : screen
    case 'back':
      return screen.kind === 'viewer' ? screen : { kind: 'viewer' }
    case 'open-menu':
      return setMenu(screen, 'open')
    case 'close-menu':
      return setMenu(screen, 'closed')
    case 'toggle-paging':
      if (screen.kind !== 'fullscreen') return screen
      return {
        kind: 'fullscreen',
        menu: 'closed',
        paging: screen.paging === 'hidden' ? 'shown' : 'hidden',
      }
  }
}
