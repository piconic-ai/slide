import files from './fonts.generated.json'

/** The rules of the two faces that `HEAD_FONTS` names; see DESIGN.md, "書体". */
const face = (family: string, weight: string, file: string, range: string) =>
  `@font-face{font-family:${family};font-weight:${weight};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${range}}`

const seed = (weight: string, file: string, range: string) =>
  face("'LINE Seed JP'", weight, file, range)

const WEIGHTS = Object.keys(files.main)

/** The files of what people write, one of each weight. */
const names = (part: string, range: string) =>
  WEIGHTS.map((weight) =>
    seed(weight, `${files.names.folder}/${weight}-${part}.woff2`, range),
  )

const hex = (value: number) => value.toString(16).toUpperCase()

/**
 * Arial, which Windows, macOS and iOS have, drawn as wide as Outfit is on
 * average, so that lines keep their breaks when Outfit arrives (F03-AC223).
 * `size` was measured over the English words of the interface on 2026-12-25.
 * Android has none and goes on to its own Roboto, which is within 3% of
 * Outfit as it is. The ascent and descent are Outfit's, 1 and 0.26, before
 * that scaling.
 */
const standIn = (weight: string, size: number) =>
  `@font-face{font-family:'Outfit Fallback';font-weight:${weight};src:local('Arial Bold'),local('Arial-BoldMT');size-adjust:${size}%;ascent-override:${(10_000 / size).toFixed(1)}%;descent-override:${(2_600 / size).toFixed(1)}%;line-gap-override:0%;unicode-range:${files.outfit.range}}`

/**
 * The faces of the service's own words, for the shared stylesheet, which a
 * page waits for before it is drawn.
 */
export const fontFacesCss = [
  ...Object.entries(files.main).map(([weight, { file, range }]) =>
    seed(weight, file, range),
  ),
  face('Outfit', '700 800', files.outfit.file, files.outfit.range),
  standIn('700', 95),
  standIn('800', 97),
].join('\n')

/**
 * The faces of every character people write, for a sheet of their own, which a
 * page waits for as well (F03-AC296). A browser takes a character from the last
 * rule that covers it: this sheet stands before the shared one, so what the
 * service's own words have comes from there, and in here the characters used
 * most, 12 to a file, stand after the rest, which goes by blocks of code points.
 */
export const nameFacesCss = [
  ...files.names.first.flatMap((first) => {
    const start = Number.parseInt(first, 16)
    const end = start + files.names.size - 1
    return names(first, `U+${hex(start)}-${hex(end)}`)
  }),
  ...files.names.common.flatMap((range, n) => names(`common-${n}`, range)),
].join('\n')
