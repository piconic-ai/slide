/**
 * The colours a slide can have, by the names DESIGN.md gives them.
 * Both discs use the same colour from src/site/design-tokens.ts.
 */
export const SLIDE_COLOURS = [
  'lemon-soda',
  'sakura-mochi',
  'mikan',
  'cream-soda',
  'grape',
  'strawberry-milk',
  'choco-mint',
  'ramune',
  'black-sesame',
  'hojicha',
  'matcha',
  'blueberry',
] as const
export type SlideColours = (typeof SLIDE_COLOURS)[number]

/**
 * The colour of a slide whose author chose none (F52-AC3, F52-AC4). `key` names
 * the slide itself, whoever shows it: the ID of its deck, or the address by
 * which slides on other sites are told apart. A slide keeps its colour for
 * good, so neither the order above nor this sum (FNV-1a) may change.
 */
export function coloursOf(key: string): SlideColours {
  let sum = 0x811c9dc5
  for (const byte of new TextEncoder().encode(key))
    sum = Math.imul(sum ^ byte, 0x01000193)
  return SLIDE_COLOURS[(sum >>> 0) % SLIDE_COLOURS.length]!
}
