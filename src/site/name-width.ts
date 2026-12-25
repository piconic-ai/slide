import fonts from './fonts.generated.json'

/** What stands between the letters of a name, in ems (poster-style.ts). */
export const NAME_SPACING = -0.012

/** The characters of a `unicode-range`, in order. */
const charactersOf = (range: string) =>
  range.split(',').flatMap((part) => {
    const [first = 0, last = first] = part
      .slice(2)
      .split('-')
      .map((hex) => Number.parseInt(hex, 16))
    return Array.from({ length: last - first + 1 }, (_, n) => first + n)
  })

const LATIN = new Map(
  charactersOf(fonts.outfit.range).map((code, n) => [
    code,
    (fonts.outfit.widths[n] ?? 1000) / 1000,
  ]),
)

/** What two characters of ASCII lose or gain side by side. */
const KERNS = new Map(
  fonts.outfit.kerns
    .split('\n')
    .map((kern) => [kern.slice(0, 2), Number(kern.slice(2)) / 1000]),
)

/**
 * How much of a line a character takes. In LINE Seed JP each is as wide as it
 * is high, but the half-width kana. What neither face has is taken for wide:
 * a name with it is set a little smaller than it could be, and never runs out.
 */
function widthOf(character: string): number {
  const latin = LATIN.get(character.codePointAt(0)!)
  if (latin !== undefined) return latin
  if (/[\p{Mark}\p{Default_Ignorable_Code_Point}]/u.test(character)) return 0
  return /[\uff61-\uff9f]/u.test(character) ? 0.5 : 1
}

/** What a reader takes for one character, be it put together from several. */
const letters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** The same of such a character: an emoji is one, however many make it up. */
function widthOfLetter(letter: string): number {
  if (/\p{Emoji_Presentation}|\ufe0f/u.test(letter)) return 1.4
  let width = 0
  for (const character of letter) width += widthOf(character)
  return width
}

/**
 * How wide a name is in the heavy weight of the service's faces, in ems, up to
 * the next hundredth. A name is set as wide as the covers under it by this and
 * by CSS alone, so nothing is measured, and nothing moves, in the browser
 * (F44-AC41, F44-AC48). Japanese letters stand a little closer to some of the
 * others than counted here, so a name may end a hundredth or two short.
 */
export function nameWidth(name: string): number {
  let width = 0
  let last = ''
  for (const { segment } of letters.segment(name.normalize('NFC'))) {
    width += widthOfLetter(segment) + NAME_SPACING
    width += KERNS.get(last + segment) ?? 0
    last = segment
  }
  return Math.min(99.99, Math.ceil(Math.max(width, 0.1) * 100 - 1e-6) / 100)
}
