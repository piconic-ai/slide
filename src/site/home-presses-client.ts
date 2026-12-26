import { routeOf } from '@/zero/shared'
import { withPress, type HomePress } from './home-presses'

/**
 * Leaves a press of "show more" in the address of the page. What it asked for may
 * come after the reader has gone on: the address is of another page then, or the
 * list that it was for is not on the page any more.
 */
export function rememberPress(press: HomePress, list: Element | undefined) {
  const address = new URL(location.href)
  if (!list?.isConnected || address.pathname !== routeOf('GET /')) return
  try {
    history.replaceState(history.state, '', withPress(address, press))
  } catch {
    // A browser may limit how often: the page then comes back with less.
  }
}
