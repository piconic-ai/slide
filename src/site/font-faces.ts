import files from './fonts.generated.json'

/** The rules of the two faces that `HEAD_FONTS` names; see DESIGN.md, "書体". */
const face = (family: string, weight: string, file: string, range: string) =>
  `@font-face{font-family:${family};font-weight:${weight};font-display:swap;src:url(/fonts/${file}) format('woff2');unicode-range:${range}}`

const hex = (value: number) => value.toString(16).toUpperCase()

type Main = readonly [weight: string, { file: string; range: string }]

const main = ([weight, { file, range }]: Main) =>
  face("'LINE Seed JP'", weight, file, range)

const codePoints = (range: string) =>
  new Set(
    range.split(',').flatMap((part) => {
      const [from, to = from] = part
        .slice(2)
        .split('-')
        .map((value) => Number.parseInt(value, 16))
      return Array.from({ length: to! - from! + 1 }, (_, at) => from! + at)
    }),
  )

/** A `unicode-range` of one block, without the characters held elsewhere. */
function rangeWithout(start: number, end: number, held: ReadonlySet<number>) {
  const parts: string[] = []
  let from: number | undefined
  for (let code = start; code <= end + 1; code++) {
    const own = code <= end && !held.has(code)
    if (own) from ??= code
    else if (from !== undefined) {
      const to = code - 1
      parts.push(from === to ? hex(from) : `${hex(from)}-${hex(to)}`)
      from = undefined
    }
  }
  return parts.map((part) => `U+${part}`).join(',')
}

/** The small files, 128 code points each, for what people write. */
const blocks = ([weight, { range }]: Main) => {
  const held = codePoints(range)
  return files.blocks.first.flatMap((first) => {
    const start = Number.parseInt(first, 16)
    const rest = rangeWithout(start, start + files.blocks.size - 1, held)
    const file = `${files.blocks.folder}/${weight}-${first}.woff2`
    return rest ? [face("'LINE Seed JP'", weight, file, rest)] : []
  })
}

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
  ...Object.entries(files.main).map(main),
  face('Outfit', '700 800', files.outfit.file, files.outfit.range),
  standIn('700', 95),
  standIn('800', 97),
].join('\n')

/**
 * The faces of every other character, for a sheet of their own that no page
 * waits for: hundreds of rules, needed only where someone's name or title
 * shows. No character is in both, or it would be fetched twice.
 */
export const nameFacesCss = Object.entries(files.main)
  .flatMap(blocks)
  .join('\n')
