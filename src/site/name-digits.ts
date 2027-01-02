import type { ShownWords } from '../translations/shown-words'
import { nameWidth } from './name-width'
import { widthDigits } from './poster-shape'

/**
 * How wide a large name is, for the stylesheet. Where it came from another language, the
 * width of the page's own stands beside it, for the script that turns it back (F50-AC303).
 */
export const nameDigits = ({ text, original }: ShownWords) => ({
  ...widthDigits(nameWidth(text)),
  'data-own-width': original === undefined ? undefined : nameWidth(original),
})
