/**
 * What "show more" of the top page was pressed for, in order. It stands in the
 * address, so that the page shows as much when it is read again (F53-AC11). The
 * order counts: a slide that stands on a poster is not added to the list, but one
 * in the list stays there when its poster comes (F44-AC43). This file reaches the
 * browser, so it reads nothing.
 */
export type HomePress = 'posters' | 'slides'

const LETTERS = { posters: 'p', slides: 's' } as const
const NAME = 'more'
/** Each press is read again from the database with the page: 205 posters at most. */
export const HOME_PRESSES_KEPT = 20

/** The presses an address tells of; of an address that is none of ours, none. */
export function pressesOf(address: URL): HomePress[] {
  const letters = address.searchParams.get(NAME) ?? ''
  if (!/^[ps]*$/.test(letters)) return []
  return [...letters]
    .slice(0, HOME_PRESSES_KEPT)
    .map((letter) => (letter === LETTERS.posters ? 'posters' : 'slides'))
}

/** The address after one press more; what else it says stays. */
export function withPress(address: URL, press: HomePress) {
  const after = new URL(address)
  const presses = [...pressesOf(address), press].slice(0, HOME_PRESSES_KEPT)
  after.searchParams.set(NAME, presses.map((one) => LETTERS[one]).join(''))
  return after
}

/** The address of the page as it first was. */
export function withoutPresses(address: URL) {
  const before = new URL(address)
  before.searchParams.delete(NAME)
  return before
}
