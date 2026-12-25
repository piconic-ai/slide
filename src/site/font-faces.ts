import files from './fonts.generated.json'

/**
 * What headings, names and buttons are set in; see DESIGN.md, "書体". Latin
 * letters take the first face and Japanese the second. The others stand in
 * until the files arrive, and when they do not.
 */
export const HEAD_FONTS =
  "Outfit, 'LINE Seed JP', 'Outfit Fallback', 'Hiragino Sans', 'Noto Sans JP', sans-serif"

const face = (family: string, weight: string, file: string, range: string) =>
  `@font-face{font-family:${family};font-weight:${weight};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${range}}`

const hex = (value: number) => value.toString(16).toUpperCase()

/** The small files, 128 code points each, for what people write. */
const blocks = (weight: string) =>
  files.blocks.first.map((first) => {
    const start = Number.parseInt(first, 16)
    return face(
      "'LINE Seed JP'",
      weight,
      `${files.blocks.folder}/${weight}-${first}.woff2`,
      `U+${hex(start)}-${hex(start + files.blocks.size - 1)}`,
    )
  })

const main = ([weight, { file, range }]: [
  string,
  { file: string; range: string },
]) => face("'LINE Seed JP'", weight, file, range)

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
 * The faces, for the shared stylesheet. A character is looked for in the
 * last rule that covers it, so the two files with the service's own words
 * come after the small ones and are the only ones a page of the service
 * needs before anyone's name shows.
 */
export const fontFacesCss = [
  ...['700', '800'].flatMap(blocks),
  ...Object.entries(files.main).map(main),
  face('Outfit', '700 800', files.outfit.file, files.outfit.range),
  standIn('700', 95),
  standIn('800', 97),
].join('\n')
