/** The first letter that JSON writes as it is, whatever byte is added to it. */
const ZERO = 0x100
/** How many letters are made at once: a call takes only so many arguments. */
const AT_ONCE = 3 * 1024

/**
 * A picture as letters, one for the red, green and blue of each pixel, for
 * opened-picture-read.ts to read. It is given as a canvas tells it, and it covers
 * what is under it: how far one can see through it is left out.
 */
export function lettersOf(pixels: Uint8ClampedArray) {
  let letters = ''
  let some: number[] = []
  for (let at = 0; at < pixels.length; at += 4) {
    for (const byte of pixels.subarray(at, at + 3)) some.push(ZERO + byte)
    if (some.length < AT_ONCE) continue
    letters += String.fromCharCode(...some)
    some = []
  }
  return letters + String.fromCharCode(...some)
}
