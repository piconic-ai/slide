import { expect, test } from 'vitest'
import { pixelsOf } from './opened-picture-read'
import { lettersOf } from './opened-picture-write'

/** Every byte, in each of the three colours of 2,000 pixels. */
const picture = Uint8ClampedArray.from({ length: 8_000 }, (_, at) =>
  at % 4 === 3 ? 255 : (at * 7) % 256,
)

test('F53-AC4: Given a picture that a list shows, When it is handed over as letters, Then the page of the slide reads the same pixels, and JSON makes it no longer', () => {
  const letters = lettersOf(picture)
  expect(letters).toHaveLength(6_000)
  expect(JSON.stringify(letters)).toHaveLength(6_002)
  expect(pixelsOf(JSON.parse(JSON.stringify(letters)))).toEqual(picture)
})

test('F53-AC4: Given a picture that one can see through, When it is handed over, Then it covers what is under it', () => {
  expect(pixelsOf(lettersOf(Uint8ClampedArray.of(1, 2, 3, 0)))).toEqual(
    Uint8ClampedArray.of(1, 2, 3, 255),
  )
})

test('F53-AC4: Given a picture without a pixel, When it is handed over, Then nothing is read from it', () => {
  expect(pixelsOf(lettersOf(new Uint8ClampedArray()))).toHaveLength(0)
})
