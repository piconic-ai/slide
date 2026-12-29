/**
 * Where the opening of a page of slides is, on the root of the page (F03-AC286). The
 * script that moves it on (slide-opening-client.ts) and the stylesheet go by this.
 */
export const OPENING = 'data-opening'

export type Opening =
  /** The two discs with a blank slide between them, the logo, and whose slides they are. */
  | 'blank'
  /** The slides are late: all else is there already. */
  | 'named'
  /** The discs beat once, and the slide is lit. */
  | 'lit'
  /** All else has come too. The slide may still be on its way to its own light. */
  | 'whole'

/** For so long the logo is seen, in ms, however soon the slides are there. */
export const HOLD = 240
/** The discs draw themselves in, and the slide is lit as they let go. */
export const BEAT = 90
export const LIGHT = 230
/** How long all else takes to come. */
export const REST = 180
/** After so long since the first picture all else comes without the slides. */
export const LATE = 900
/** After so long their place shows whatever it has. */
export const LONGEST = 3000
/** So long after their frame has loaded, slides that tell anything have begun to. */
export const WORD = 100
/** For so long after a finger has gone, its click may still look for what it is on. */
export const CLICK = 50
