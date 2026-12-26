import { withPress, type HomePress } from './home-presses'

/** Leaves a press of "show more" in the address of the page. */
export function rememberPress(press: HomePress) {
  try {
    history.replaceState(
      history.state,
      '',
      withPress(new URL(location.href), press),
    )
  } catch {
    // A browser may limit how often: the page then comes back with less.
  }
}
