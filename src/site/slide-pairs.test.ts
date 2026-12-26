import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import { slideColourNames } from '../decks/slide-colour-names'
import { contrastOf, inkOn, slideColours } from './design-tokens'

/** The rows of the pairs in DESIGN.md: names, two colours, two inks. */
const rows = [
  ...readFileSync(new URL('../../DESIGN.md', import.meta.url), 'utf8').matchAll(
    /^\| (.+?) \/ (.+?) \| `(#[0-9a-f]{6})` \| `(#[0-9a-f]{6})` \| (黒|白) \/ (黒|白) \|$/gmu,
  ),
].map(([, ja, en, author, reader, onAuthor, onReader]) => ({
  names: [ja, en],
  colours: [author, reader],
  inks: [onAuthor, onReader],
}))

const inkName = (colour: string) => (inkOn(colour) === '#ffffff' ? '白' : '黒')

test('F03-AC230: Given the pairs of DESIGN.md, When compared with those of the site, Then the names, the colours and what is written on the discs are the same, and it can be read', () => {
  expect(rows).toEqual(
    SLIDE_COLOURS.map((pair) => ({
      names: [slideColourNames.ja[pair], slideColourNames.en[pair]],
      colours: slideColours[pair],
      inks: slideColours[pair].map(inkName),
    })),
  )
  for (const colour of Object.values(slideColours).flat())
    expect(contrastOf(inkOn(colour), colour), colour).toBeGreaterThanOrEqual(
      4.5,
    )
})
