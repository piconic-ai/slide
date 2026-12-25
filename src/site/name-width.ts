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
  if (/[\uff61-\uff9f]/u.test(character)) return 0.5
  return /\p{Emoji_Presentation}/u.test(character) ? 1.4 : 1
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
  for (const character of name.normalize('NFC')) {
    width += widthOf(character) + NAME_SPACING
    width += KERNS.get(last + character) ?? 0
    last = character
  }
  return Math.min(99.99, Math.ceil(Math.max(width, 0.1) * 100 - 1e-6) / 100)
}

/**
 * A width as the attributes that bring it to the stylesheet, a digit each: the
 * pages' policy lets no element bring a style of its own.
 */
export function widthDigits(width: number) {
  const all = Math.round(width * 100)
  const digit = (place: number) => Math.floor(all / place) % 10 || undefined
  return {
    'data-tens': digit(1000),
    'data-ones': digit(100),
    'data-tenths': digit(10),
    'data-hundredths': digit(1),
  }
}
