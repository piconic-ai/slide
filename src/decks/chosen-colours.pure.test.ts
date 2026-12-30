import { expect, test } from 'vitest'
import { chosenColoursSchema } from './chosen-colours'
import { SLIDE_COLOURS } from './slide-colours'

test('F52-AC2: Given the name of each colour, When a choice is read, Then it is that colour', () => {
  expect(SLIDE_COLOURS.map((name) => chosenColoursSchema.parse(name))).toEqual(
    SLIDE_COLOURS,
  )
})

test.each([null, '', 'Matcha', ' matcha', 'vanilla', '#ffd23c'])(
  'F52-AC3: Given %j where a choice is kept, When it is read, Then the author chose none',
  (kept) => {
    expect(chosenColoursSchema.parse(kept)).toBeNull()
  },
)

test('Given a row without the column, When a choice is read, Then it is an error and not a slide without a choice', () => {
  expect(chosenColoursSchema.safeParse(undefined).success).toBe(false)
})
