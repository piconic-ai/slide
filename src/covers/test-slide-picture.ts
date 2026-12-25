/**
 * A slide as a browser takes it: a JPEG, 1280 by 720, with words on a plain
 * colour change, or on something as busy as a photograph.
 */
export async function slidePicture(
  images: Env['IMAGES'],
  ground: 'plain' | 'photograph' = 'plain',
) {
  const lines = Array.from(
    { length: 9 },
    (_, n) =>
      `<text x="80" y="${150 + n * 62}" font-size="40" fill="#fff">Line ${n} of what the talk is about</text>`,
  )
  const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720"><defs><linearGradient id="g"><stop stop-color="#ff5a6e"/><stop offset="1" stop-color="#0f6f8f"/></linearGradient><filter id="p"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="5" seed="3"/></filter></defs><rect width="1280" height="720" fill="url(#g)"/>${ground === 'photograph' ? '<rect width="1280" height="720" filter="url(#p)"/>' : ''}${lines.join('')}</svg>`
  const jpeg = await images
    .input(new Blob([drawing]).stream())
    .output({ format: 'image/jpeg' })
  return new Uint8Array(await jpeg.response().arrayBuffer())
}

/** The kind, width and height of the image in an answer. */
export async function pictureIn(images: Env['IMAGES'], response: Response) {
  const info = await images.info(
    new Blob([await response.arrayBuffer()]).stream(),
  )
  return 'width' in info ? [info.format, info.width, info.height] : info
}
