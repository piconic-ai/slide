import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import { slideColourNames } from '../decks/slide-colour-names'
import { contrastOf, slideColours } from './design-tokens'

/** The slide colour names and values in DESIGN.md. */
const rows = [
  ...readFileSync(new URL('../../DESIGN.md', import.meta.url), 'utf8').matchAll(
    /^\| (.+?) \/ (.+?) \| `(#[0-9a-f]{6})` \|$/gmu,
  ),
].map(([, ja, en, colour]) => ({
  names: [ja, en],
  colour,
}))

test('F03-AC230: Given the slide colours in DESIGN.md, When compared with the site, Then the names and colours match and black text is readable on every disc', () => {
  expect(rows).toEqual(
    SLIDE_COLOURS.map((name) => ({
      names: [slideColourNames.ja[name], slideColourNames.en[name]],
      colour: slideColours[name],
    })),
  )
  for (const colour of Object.values(slideColours))
    expect(contrastOf('#000000', colour), colour).toBeGreaterThanOrEqual(4.5)
})
