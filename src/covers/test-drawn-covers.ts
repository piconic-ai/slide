/**
 * A browser that draws every slide as the same picture, one that the service can
 * make small, and none while `none` says so.
 */
export async function drawnCovers(
  images: Env['IMAGES'],
  none: () => boolean = () => false,
) {
  const picture = await images
    .input(
      new Blob([
        `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">${Array.from(
          { length: 400 },
          (_, n) =>
            `<rect x="${(n % 20) * 64}" y="${Math.floor(n / 20) * 36}" width="64" height="36" fill="hsl(${n * 47} 80% 60%)"/>`,
        ).join('')}</svg>`,
      ]).stream(),
    )
    .output({ format: 'image/jpeg' })
  const cover = await picture.response().arrayBuffer()
  return {
    shoot: async () =>
      none()
        ? new Response('{}', { status: 500 })
        : new Response(cover, { headers: { 'Content-Type': 'image/jpeg' } }),
  }
}
