const ZERO = 0x100

/** The pixels of a picture that opened-picture-write.ts wrote, for a canvas. */
export function pixelsOf(letters: string) {
  const pixels = new Uint8ClampedArray((letters.length / 3) * 4).fill(255)
  for (let at = 0, letter = 0; letter < letters.length; at += 4) {
    pixels[at] = letters.charCodeAt(letter++) - ZERO
    pixels[at + 1] = letters.charCodeAt(letter++) - ZERO
    pixels[at + 2] = letters.charCodeAt(letter++) - ZERO
  }
  return pixels
}
